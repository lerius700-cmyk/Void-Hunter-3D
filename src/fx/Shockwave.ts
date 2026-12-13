/**
 * VOID HUNTER 3D — shockwave rings.
 *
 * A small pool of additive billboard rings. Each one expands from zero radius
 * to full while fading, driven entirely by a `uProgress` uniform, so the CPU
 * cost is a single float write per active ring per frame.
 *
 * Rings are the fastest way to make an impact *legible*: the eye reads the
 * radius as an area of effect before it reads any of the particles.
 */
import * as THREE from 'three';

const RING_VERT = /* glsl */ `
precision highp float;
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const RING_FRAG = /* glsl */ `
precision highp float;

uniform float uProgress;   // 0..1 ring radius
uniform float uThickness;  // ring thickness in normalized units
uniform float uOpacity;
uniform float uDisc;       // >0 blends in a filled shockwave disc
uniform vec3  uColor;
uniform vec3  uCoreColor;

varying vec2 vUv;

void main() {
  float d = length(vUv - 0.5) * 2.0;

  // Ring thins as it expands, like a real pressure wave.
  float t = uThickness * (1.0 - uProgress * 0.45);
  float ring = smoothstep(t, 0.0, abs(d - uProgress));
  float glow = smoothstep(t * 3.2, 0.0, abs(d - uProgress)) * 0.28;

  float a = (ring + glow) * uOpacity;

  if (uDisc > 0.0) {
    float disc = smoothstep(uProgress, uProgress * 0.2, d);
    a = max(a, disc * uDisc * uOpacity);
  }

  // Never draw outside the quad.
  a *= 1.0 - smoothstep(0.92, 1.0, d);
  if (a < 0.004) discard;

  // Only the very crest goes to the hot core colour. A full mix to white turns
  // every impact into a flat white hoop that reads as a hole in the screen.
  vec3 col = mix(uColor, uCoreColor, ring * 0.4);
  gl_FragColor = vec4(col * a, a);
  #include <colorspace_fragment>
}
`;

interface RingSlot {
  mesh: THREE.Mesh;
  material: THREE.ShaderMaterial;
  active: boolean;
  life: number;
  maxLife: number;
  from: number;
  to: number;
  thickness: number;
  disc: number;
  /** Screen-facing roll. */
  spin: number;
  tilt: number;
}

const _c = new THREE.Color();

export class ShockwavePool {
  readonly group = new THREE.Group();
  private slots: RingSlot[] = [];
  private cursor = 0;
  private baseOpacity = 1;

  constructor(capacity = 18) {
    this.group.name = 'shockwaves';
    this.group.frustumCulled = false;

    const geo = new THREE.PlaneGeometry(1, 1);
    for (let i = 0; i < capacity; i++) {
      const material = new THREE.ShaderMaterial({
        vertexShader: RING_VERT,
        fragmentShader: RING_FRAG,
        transparent: true,
        depthWrite: false,
        depthTest: true,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        uniforms: {
          uProgress: { value: 0 },
          uThickness: { value: 0.14 },
          uOpacity: { value: 0 },
          uDisc: { value: 0 },
          uColor: { value: new THREE.Color(1, 1, 1) },
          uCoreColor: { value: new THREE.Color(1, 1, 1) },
        },
      });
      const mesh = new THREE.Mesh(geo, material);
      mesh.visible = false;
      mesh.renderOrder = 18;
      mesh.frustumCulled = false;
      this.group.add(mesh);
      this.slots.push({
        mesh,
        material,
        active: false,
        life: 0,
        maxLife: 1,
        from: 0,
        to: 1,
        thickness: 0.14,
        disc: 0,
        spin: 0,
        tilt: 0,
      });
    }
  }

  setBaseOpacity(v: number): void {
    this.baseOpacity = v;
  }

  /** Fire a ring. `to` is the final radius in world units. */
  spawn(opts: {
    x: number;
    y: number;
    z?: number;
    /** Final radius in world units. */
    radius: number;
    life?: number;
    color?: THREE.ColorRepresentation;
    coreColor?: THREE.ColorRepresentation;
    thickness?: number;
    /** 0 = ring, 1 = filled disc. */
    disc?: number;
    /** Ring plane orientation. Default faces the camera. */
    tilt?: number;
    opacity?: number;
  }): void {
    const s = this.slots[this.cursor];
    this.cursor = (this.cursor + 1) % this.slots.length;

    s.active = true;
    s.life = opts.life ?? 0.45;
    s.maxLife = s.life;
    s.from = 0.06;
    s.to = opts.radius;
    s.thickness = opts.thickness ?? 0.14;
    s.disc = opts.disc ?? 0;
    s.spin = Math.random() * Math.PI * 2;
    s.tilt = opts.tilt ?? 0;

    s.mesh.visible = true;
    s.mesh.position.set(opts.x, opts.y, opts.z ?? 0);
    s.mesh.rotation.set(0, 0, s.spin);
    s.material.uniforms.uColor.value.set(opts.color ?? 0xffffff);
    s.material.uniforms.uCoreColor.value.set(opts.coreColor ?? 0xffffff);
    s.material.uniforms.uThickness.value = s.thickness;
    s.material.uniforms.uDisc.value = s.disc;
    s.material.uniforms.uProgress.value = 0;
    s.material.uniforms.uOpacity.value = 0;
    s.mesh.scale.setScalar(s.from * 2);
  }

  update(dt: number): void {
    for (const s of this.slots) {
      if (!s.active) continue;
      s.life -= dt;
      if (s.life <= 0) {
        s.active = false;
        s.mesh.visible = false;
        continue;
      }
      const u = 1 - s.life / s.maxLife; // 0..1 progress

      // Ease-out expansion: fast punch out, then settle.
      const eased = 1 - Math.pow(1 - u, 3);
      const radius = s.from + (s.to - s.from) * eased;

      s.mesh.scale.setScalar(radius * 2);
      s.material.uniforms.uProgress.value = Math.min(0.99, eased);
      s.material.uniforms.uOpacity.value = (1 - u) * (1 - u) * this.baseOpacity;
    }
  }

  clear(): void {
    for (const s of this.slots) {
      s.active = false;
      s.mesh.visible = false;
    }
  }

  dispose(): void {
    for (const s of this.slots) s.material.dispose();
    this.slots[0]?.mesh.geometry.dispose();
  }
}

/** Convenience: a colored impact ring at a point. */
export function impactRing(
  pool: ShockwavePool,
  x: number, y: number, z: number,
  radius: number,
  color: THREE.ColorRepresentation,
): void {
  pool.spawn({ x, y, z, radius, life: 0.32, color, coreColor: 0xffffff, thickness: 0.2 });
}

export { _c as _shockColorScratch };
