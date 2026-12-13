/**
 * VOID HUNTER 3D — inverted-hull outlines.
 *
 * This is the "mejor bordeado" pass. Every ship, enemy, boss and asteroid gets
 * a second mesh rendered with `BackSide` whose vertices are pushed outward
 * along a *welded smooth normal*, giving a watertight, crack-free contour even
 * on hard-edged low-poly geometry (naive normal-push outlines split open at
 * every crease — the single most common mistake in toon rendering).
 *
 * The push happens in clip space, so outline width is constant in SCREEN
 * pixels regardless of depth. A ship 200 units away gets exactly the same
 * 2px contour as one in your face.
 */
import * as THREE from 'three';

// ---------------------------------------------------------------------------
// Welded outline normals
// ---------------------------------------------------------------------------

/**
 * Compute a smoothed normal attribute (`outlineNormal`) by welding coincident
 * vertices. Idempotent; safe to call on shared geometry.
 *
 * @param geometry  geometry to augment (mutated in place)
 * @param weldTol   position tolerance in object units
 */
export function computeOutlineNormals(
  geometry: THREE.BufferGeometry,
  weldTol = 1e-4,
): void {
  const pos = geometry.getAttribute('position');
  const nrm = geometry.getAttribute('normal');
  if (!pos || !nrm) return;

  const count = pos.count;
  const out = new Float32Array(count * 3);
  const buckets = new Map<string, number[]>();

  const inv = 1 / weldTol;
  for (let i = 0; i < count; i++) {
    const key =
      `${Math.round(pos.getX(i) * inv)}|` +
      `${Math.round(pos.getY(i) * inv)}|` +
      `${Math.round(pos.getZ(i) * inv)}`;
    let b = buckets.get(key);
    if (!b) {
      b = [];
      buckets.set(key, b);
    }
    b.push(i);
  }

  for (const group of buckets.values()) {
    let nx = 0;
    let ny = 0;
    let nz = 0;
    for (const i of group) {
      nx += nrm.getX(i);
      ny += nrm.getY(i);
      nz += nrm.getZ(i);
    }
    const l = Math.hypot(nx, ny, nz);
    if (l > 1e-6) {
      nx /= l;
      ny /= l;
      nz /= l;
    } else {
      nx = 0;
      ny = 1;
      nz = 0;
    }
    for (const i of group) {
      out[i * 3 + 0] = nx;
      out[i * 3 + 1] = ny;
      out[i * 3 + 2] = nz;
    }
  }

  geometry.setAttribute('outlineNormal', new THREE.BufferAttribute(out, 3));
}

// ---------------------------------------------------------------------------
// Outline material
// ---------------------------------------------------------------------------

const OUTLINE_VERT = /* glsl */ `
precision highp float;

// NOTE: position / normal / instanceMatrix are declared by three.js in the
// ShaderMaterial vertex prefix. Only our custom attribute is declared here.
attribute vec3 outlineNormal;

uniform float uThickness;   // screen-space thickness in NDC units
uniform float uPulse;       // 0 = steady, >0 = grows on hit

varying float vDepth;

void main() {
  vec4 localPos = vec4(position, 1.0);
  vec3 n = outlineNormal;
  #ifdef USE_INSTANCING
    localPos = instanceMatrix * localPos;
    n = mat3(instanceMatrix) * n;
  #endif

  vec4 worldPos = modelMatrix * localPos;
  vec4 mvPos = viewMatrix * worldPos;

  // Normal into view space, then into clip space.
  vec3 vn = normalize(normalMatrix * n);
  vec3 clipN = (projectionMatrix * vec4(vn, 0.0)).xyz;

  vec4 clip = projectionMatrix * mvPos;

  // Scale by w so the offset is a constant number of pixels on screen.
  float w = uThickness * (1.0 + uPulse);
  clip.xy += normalize(clipN.xy + vec2(1e-6)) * w * clip.w;

  vDepth = -mvPos.z;
  gl_Position = clip;
}
`;

const OUTLINE_FRAG = /* glsl */ `
precision highp float;

uniform vec3  uColor;
uniform float uOpacity;
uniform float uFlash;      // 0..1 — outline flares white on impact

uniform vec3  fogColor;
uniform float fogNear;
uniform float fogFar;

varying float vDepth;

void main() {
  float f = smoothstep(fogNear, fogFar, vDepth);
  vec3 col = mix(uColor, fogColor, f);
  col = mix(col, vec3(1.0), clamp(uFlash, 0.0, 1.0));
  gl_FragColor = vec4(col, uOpacity);
  #include <colorspace_fragment>
}
`;

export interface OutlineMaterial extends THREE.ShaderMaterial {
  uThickness: THREE.IUniform<number>;
  uPulse: THREE.IUniform<number>;
  uFlash: THREE.IUniform<number>;
  uColor: THREE.IUniform<THREE.Color>;
  uOpacity: THREE.IUniform<number>;
  fogColor: THREE.IUniform<THREE.Color>;
  fogNear: THREE.IUniform<number>;
  fogFar: THREE.IUniform<number>;
}

export function makeOutlineMaterial(opts?: {
  color?: THREE.ColorRepresentation;
  /** Thickness as a fraction of screen height. ~0.0045 ≈ 3px at 720p. */
  thickness?: number;
  opacity?: number;
}): OutlineMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: OUTLINE_VERT,
    fragmentShader: OUTLINE_FRAG,
    uniforms: {
      uThickness: { value: opts?.thickness ?? 0.0045 },
      uPulse: { value: 0 },
      uFlash: { value: 0 },
      uColor: { value: new THREE.Color(opts?.color ?? 0x05060f) },
      uOpacity: { value: opts?.opacity ?? 1 },
      fogColor: { value: new THREE.Color(0, 0, 0) },
      fogNear: { value: 40 },
      fogFar: { value: 95 },
    },
    side: THREE.BackSide,
    transparent: (opts?.opacity ?? 1) < 1,
    depthWrite: true,
    depthTest: true,
  }) as OutlineMaterial;
}

// ---------------------------------------------------------------------------
// Outlinable mesh
// ---------------------------------------------------------------------------

const DEFAULT_OUTLINE_COLOR = 0x05060f;

export interface OutlinedMesh extends THREE.Mesh {
  /** The inverted-hull child. Keep transforms in sync by parenting. */
  outline: THREE.Mesh;
  outlineMaterial: OutlineMaterial;
}

/**
 * Wrap a geometry-bearing mesh in a toon + outline pair.
 *
 * The returned mesh is the "body": it holds the toon material and the outline
 * as a child, so a single `position/rotation/scale` write moves both.
 */
export function addOutline(
  mesh: THREE.Mesh,
  opts?: {
    color?: THREE.ColorRepresentation;
    thickness?: number;
    opacity?: number;
    /** Skip auto-welding when the caller already provided outlineNormal. */
    assumeWelded?: boolean;
  },
): OutlinedMesh {
  const geo = mesh.geometry as THREE.BufferGeometry;
  if (!opts?.assumeWelded && !geo.getAttribute('outlineNormal')) {
    if (!geo.getAttribute('normal')) geo.computeVertexNormals();
    computeOutlineNormals(geo);
  }

  const mat = makeOutlineMaterial({
    color: opts?.color ?? DEFAULT_OUTLINE_COLOR,
    thickness: opts?.thickness,
    opacity: opts?.opacity,
  });

  const outline = new THREE.Mesh(geo, mat);
  outline.name = `${mesh.name || 'mesh'}:outline`;
  outline.frustumCulled = mesh.frustumCulled;
  outline.renderOrder = (mesh.renderOrder ?? 0) - 1;
  mesh.add(outline);

  const out = mesh as OutlinedMesh;
  out.outline = outline;
  out.outlineMaterial = mat;
  return out;
}

/**
 * Batch-attach outlines to every mesh under `root` in one pass.
 * Returns the created outline materials so fog can be updated centrally.
 */
export function outlineHierarchy(
  root: THREE.Object3D,
  opts?: { color?: THREE.ColorRepresentation; thickness?: number },
): OutlineMaterial[] {
  const created: OutlineMaterial[] = [];
  const targets: THREE.Mesh[] = [];
  root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh && !(o as THREE.Mesh).name.endsWith(':outline')) {
      targets.push(o as THREE.Mesh);
    }
  });
  for (const m of targets) {
    if (m.material instanceof THREE.ShaderMaterial && m.material.side === THREE.BackSide) {
      continue;
    }
    created.push(addOutline(m, opts).outlineMaterial);
  }
  return created;
}
