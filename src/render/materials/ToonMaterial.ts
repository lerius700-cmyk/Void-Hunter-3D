/**
 * VOID HUNTER 3D — cel-shading material.
 *
 * The single biggest visual upgrade over the pygame build. Instead of flat
 * sprites we shade real geometry with a hand-tuned toon ramp:
 *
 *   - 3 discrete light bands with a cool-shadow / warm-light split
 *   - a hard-clipped anime specular lobe
 *   - fresnel rim light tinted with the active theme accent
 *   - optional procedural panel lines + surface grain for interior linework
 *   - a hit-flash channel and an emissive channel driven by game state
 *
 * Materials are created per-entity (each needs its own uniforms) but three.js
 * caches the compiled program by shader source, so N material instances cost
 * exactly one GLSL program.
 */
import * as THREE from 'three';
import { getTheme, type RGB, type ThemeName } from '../../core/palette';

const TOON_VERT = /* glsl */ `
precision highp float;

// NOTE: position / normal / uv / color / instanceMatrix / instanceColor are
// declared by three.js in the ShaderMaterial vertex prefix (see
// WebGLProgram.js). Declaring them again here is a GLSL redeclaration error,
// so we only add our own custom attribute below.
attribute vec3 outlineNormal;

uniform float uTime;
uniform float uPulse;      // engine throb amount
uniform float uSquash;     // dash squash & stretch along Y
uniform float uFlap;       // wing flap phase for enemies
uniform float uFlapAmp;
uniform float uFlapAxis;   // 0 = flap around X, 1 = around Z

varying vec3 vNormalW;
varying vec3 vViewDirW;
varying vec3 vColor;
varying vec3 vLocal;
varying float vDepth;
varying float vEdge;       // 0 at the silhouette, 1 facing camera — used for rim

#ifdef USE_BUMP
// Detail relief needs three things the lighting normal alone cannot give: the
// object-space position (already in vLocal, so no UVs or tangents are needed —
// the merged procedural hulls have neither), the object-space normal, and the
// object->world rotation basis so the height gradient can be rotated into
// world space. The basis is the same one that produces vNormalW, so the
// perturbed normal stays consistent with the unperturbed one.
varying vec3 vNormalObj;
varying vec3 vBumpX;
varying vec3 vBumpY;
varying vec3 vBumpZ;
#endif

void main() {
  vec3 pos = position;
  vec3 nrm = normalize(normal);

  // --- Wing flap: rotate around the body axis, weighted by distance from it.
  if (uFlapAmp > 0.0) {
    float side = sign(pos.x);
    float reach = clamp(abs(pos.x) * 1.6, 0.0, 1.0);
    float a = sin(uTime * 7.0 + uFlap) * uFlapAmp * reach * side;
    float ca = cos(a), sa = sin(a);
    if (uFlapAxis < 0.5) {
      // rotate in the XY plane (roll about Z)
      pos.xy = vec2(pos.x * ca - pos.y * sa, pos.x * sa + pos.y * ca);
      nrm.xy = vec2(nrm.x * ca - nrm.y * sa, nrm.x * sa + nrm.y * ca);
    } else {
      // rotate in the ZY plane (pitch about X)
      pos.zy = vec2(pos.z * ca - pos.y * sa, pos.z * sa + pos.y * ca);
      nrm.zy = vec2(nrm.z * ca - nrm.y * sa, nrm.z * sa + nrm.y * ca);
    }
  }

  // --- Squash & stretch (dash): scale about the local origin, biased nose-down.
  if (abs(uSquash) > 0.001) {
    float w = 1.0 - uSquash * 0.55;
    float h = 1.0 + uSquash;
    pos.xz *= w;
    pos.y *= h;
  }

  vec4 worldPos = modelMatrix * vec4(pos, 1.0);

  #ifdef USE_INSTANCING
    worldPos = modelMatrix * instanceMatrix * vec4(pos, 1.0);
  #endif

  vec4 mvPos = viewMatrix * worldPos;

  // Normals: instancing-safe (mat3 of instanceMatrix, then modelMatrix).
  vec3 objectNormal = nrm;
  #ifdef USE_INSTANCING
    objectNormal = mat3(instanceMatrix) * nrm;
  #endif
  vNormalW = normalize(mat3(modelMatrix) * objectNormal);

  vViewDirW = normalize(cameraPosition - worldPos.xyz);

  #ifdef USE_INSTANCING_COLOR
    vColor = color * instanceColor;
  #else
    vColor = color;
  #endif

  vLocal = position;

  #ifdef USE_BUMP
    vNormalObj = objectNormal;
    mat3 basis = mat3(modelMatrix);
    #ifdef USE_INSTANCING
      basis = basis * mat3(instanceMatrix);
    #endif
    vBumpX = basis[0];
    vBumpY = basis[1];
    vBumpZ = basis[2];
  #endif

  // Rim strength: grazing angles only.
  vEdge = 1.0 - clamp(dot(normalize(vNormalW), vViewDirW), 0.0, 1.0);

  vDepth = -mvPos.z;
  gl_Position = projectionMatrix * mvPos;
}
`;

const TOON_FRAG = /* glsl */ `
precision highp float;

uniform vec3  uShadowTint;   // cool color in the darkest band
uniform vec3  uMidTint;      // base albedo tint for the mid band
uniform vec3  uLightTint;    // the lit band
uniform vec3  uRimColor;     // fresnel / theme accent
uniform vec3  uKeyDir;       // key light direction (world, normalized)
uniform vec3  uFillDir;      // fill light direction (world, normalized)
uniform vec3  uSpecColor;
uniform float uSpecPower;
uniform float uSpecThreshold;
uniform float uRimPower;
uniform float uRimStrength;
uniform float uBands;        // number of light bands (2..4)
uniform float uAmbient;
uniform float uFlash;        // 0..1 white hit flash
uniform vec3  uFlashColor;
uniform float uEmissive;     // 0..1 additive self-illumination
uniform float uOpacity;
uniform float uPanelLines;   // 0 disables, 1 enables procedural panel seams
uniform float uPanelScale;
uniform float uGrain;        // surface noise amount
uniform float uTime;
uniform float uDissolve;     // 0..1 burn-away from the top
uniform vec3  uDissolveColor;

uniform vec3  fogColor;
uniform float fogNear;
uniform float fogFar;

varying vec3 vNormalW;
varying vec3 vViewDirW;
varying vec3 vColor;
varying vec3 vLocal;
varying float vDepth;
varying float vEdge;

#ifdef USE_BUMP
varying vec3 vNormalObj;
varying vec3 vBumpX;
varying vec3 vBumpY;
varying vec3 vBumpZ;
uniform float uBump;       // slope -> normal conversion; 0 disables the relief
uniform float uBumpScale;  // noise frequency, in object units
#endif

// Cheap value noise for surface grain.
float hash13(vec3 p) {
  p = fract(p * 0.3183099 + vec3(0.71, 0.113, 0.419));
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
float vnoise(vec3 x) {
  vec3 i = floor(x), f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(hash13(i + vec3(0,0,0)), hash13(i + vec3(1,0,0)), f.x),
        mix(hash13(i + vec3(0,1,0)), hash13(i + vec3(1,1,0)), f.x), f.y),
    mix(mix(hash13(i + vec3(0,0,1)), hash13(i + vec3(1,0,1)), f.x),
        mix(hash13(i + vec3(0,1,1)), hash13(i + vec3(1,1,1)), f.x), f.y), f.z);
}

#ifdef USE_BUMP
/**
 * Surface height for the detail relief: two octaves of value noise, giving
 * broad panel undulation with a finer crease on top. The second octave is at
 * 2.13x rather than 2.0 so the two lattices beat against each other and the
 * result never shows a regular grid.
 *
 * The coarse octave carries most of the weight (0.78 vs 0.22) because of how
 * this is used: the diffuse response is quantised into 3 hard bands, so a
 * normal that wobbles faster than the band width does not read as surface
 * detail — it flips pixels between bands and reads as speckle. Wide and soft
 * moves the band edges organically, which is the whole point.
 */
float bumpHeight(vec3 p) {
  return vnoise(p) * 0.78 + vnoise(p * 2.13 + 7.7) * 0.22;
}
#endif

void main() {
  vec3 N = normalize(vNormalW);
  vec3 V = normalize(vViewDirW);
  if (!gl_FrontFacing) N = -N;

  #ifdef USE_BUMP
    // Perturb the lighting normal with the gradient of the height field.
    //
    // Object space, not world: evaluated on vLocal, so the relief is welded to
    // the hull and travels with it as the ship moves and rotates. A world-space
    // field would swim through the model every frame.
    //
    // Forward differences, three taps instead of the four a central difference
    // needs. The height is smooth at this frequency, so the asymmetry is below
    // the noise's own quantisation, and the extra tap is real money in a
    // fragment shader that also runs bands, rim, spec and grain.
    const float e = 0.06;
    vec3 bp = vLocal * uBumpScale;
    float h0 = bumpHeight(bp);
    vec3 grad = vec3(
      bumpHeight(bp + vec3(e, 0.0, 0.0)) - h0,
      bumpHeight(bp + vec3(0.0, e, 0.0)) - h0,
      bumpHeight(bp + vec3(0.0, 0.0, e)) - h0) / e;
    // p = vLocal * uBumpScale, so chain rule: d/d(vLocal) = d/dp * uBumpScale.
    grad *= uBumpScale;
    // Rotate the object-space slope into world space through the same basis
    // that produced vNormalW, then tilt the normal against it.
    vec3 gw = grad.x * vBumpX + grad.y * vBumpY + grad.z * vBumpZ;
    N = normalize(N - gw * uBump);
  #endif

  vec3 L = normalize(uKeyDir);
  vec3 Lf = normalize(uFillDir);

  float ndl = dot(N, L);
  float ndf = max(dot(N, Lf), 0.0) * 0.5;

  // --- Quantize the diffuse response into hard bands.
  float bands = max(uBands, 2.0);
  float lit = ndl * 0.5 + 0.5;           // wrap lighting, range 0..1
  float q = floor(lit * bands) / (bands - 1.0);
  q = clamp(q, 0.0, 1.0);
  // A short ramp between bands keeps the terminator from aliasing harshly.
  float frac = fract(lit * bands) / bands;
  q = clamp(q + smoothstep(0.38, 0.62, frac) / (bands - 1.0), 0.0, 1.0);

  // Fill light lifts the shadow side so silhouettes never go pure black.
  q = clamp(q + ndf * 0.22, 0.0, 1.0);

  // --- Base albedo from vertex color.
  vec3 albedo = vColor;
  if (uPanelLines > 0.5) {
    // Procedural panel seams in object space: a grid plus a longitudinal
    // spine, darkening the crease so the surface reads as machined.
    vec2 g = abs(fract(vLocal.xy * uPanelScale) - 0.5);
    float seam = 1.0 - smoothstep(0.0, 0.045, min(g.x, g.y));
    float spine = 1.0 - smoothstep(0.0, 0.03, abs(vLocal.x));
    float lines = clamp(seam * 0.75 + spine * 0.35, 0.0, 1.0);
    albedo = mix(albedo, albedo * 0.42, lines);
    // A faint bright edge on the lit side of each seam reads as a chamfer.
    albedo += vec3(0.06) * (seam * 0.5) * q;
  }
  if (uGrain > 0.0) {
    float n = vnoise(vLocal * 14.0);
    albedo *= 1.0 + (n - 0.5) * uGrain;
  }

  // --- Three-tone ramp: cool shadow, mid albedo, warm light.
  // NOTE: a float named "lit" already exists above, so the lit-band vec3
  // must use a different name or GLSL reports a redefinition.
  vec3 shadow = albedo * uShadowTint;
  vec3 mid    = albedo * uMidTint;
  vec3 hi     = albedo * uLightTint;
  vec3 col = q < 0.5
    ? mix(shadow, mid, q * 2.0)
    : mix(mid, hi, (q - 0.5) * 2.0);
  col = mix(col * 0.55, col, clamp(uAmbient + q * 0.45, 0.0, 1.0));

  // --- Hard-clipped anime specular.
  vec3 H = normalize(L + V);
  float spec = pow(max(dot(N, H), 0.0), uSpecPower);
  spec = smoothstep(uSpecThreshold, uSpecThreshold + 0.06, spec) * q;
  col += uSpecColor * spec;

  // --- Fresnel rim in the theme accent. This is the "neon edge" that makes
  // the whole game read as a coherent sci-fi piece.
  float rim = pow(clamp(vEdge, 0.0, 1.0), uRimPower);
  col += uRimColor * rim * uRimStrength;

  // --- Self-illumination (engines, cores, energy).
  col += albedo * uEmissive;

  // --- Hit flash.
  col = mix(col, uFlashColor, clamp(uFlash, 0.0, 1.0));

  // --- Dissolve (death burn-away).
  if (uDissolve > 0.0) {
    float n = vnoise(vLocal * 8.0);
    float cut = uDissolve * 1.25 - 0.12;
    if (n < cut) discard;
    float hot = smoothstep(cut, cut + 0.10, n);
    col = mix(col, uDissolveColor, hot * 0.92);
  }

  // --- Linear fog toward the void.
  float f = smoothstep(fogNear, fogFar, vDepth);
  col = mix(col, fogColor, f);

  gl_FragColor = vec4(col, uOpacity);
  #include <colorspace_fragment>
}
`;

export interface ToonMaterialOptions {
  /** Theme accent used for the rim light. */
  accent?: RGB;
  /** Extra tint multiplied over vertex color. */
  tint?: RGB;
  shadow?: RGB;
  light?: RGB;
  bands?: number;
  rimStrength?: number;
  rimPower?: number;
  specStrength?: number;
  specColor?: RGB;
  panelLines?: boolean;
  panelScale?: number;
  grain?: number;
  /**
   * Procedural detail relief: 0 disables it. The value is the slope-to-normal
   * conversion, so ~0.3 gives a surface that tilts the shading normal by up to
   * roughly 15 degrees. Costs four noise evaluations per pixel, so it is off
   * by default and only the big on-screen hulls turn it on.
   */
  bump?: number;
  /** Relief frequency in object units. ~7 reads as sheet-metal undulation. */
  bumpScale?: number;
  ambient?: number;
  /** Wing flap: phase, amplitude, axis. */
  flapAmp?: number;
  flapAxis?: 0 | 1;
  transparent?: boolean;
  depthWrite?: boolean;
  side?: THREE.Side;
  /** Renders the back faces too (used for engines glow shells). */
  additive?: boolean;
}

export interface ToonMaterial extends THREE.ShaderMaterial {
  uTime: THREE.IUniform<number>;
  uPulse: THREE.IUniform<number>;
  uSquash: THREE.IUniform<number>;
  uFlap: THREE.IUniform<number>;
  uFlapAmp: THREE.IUniform<number>;
  uFlash: THREE.IUniform<number>;
  uEmissive: THREE.IUniform<number>;
  uOpacity: THREE.IUniform<number>;
  uDissolve: THREE.IUniform<number>;
  uRimColor: THREE.IUniform<THREE.Color>;
  uRimStrength: THREE.IUniform<number>;
  uKeyDir: THREE.IUniform<THREE.Vector3>;
  fogColor: THREE.IUniform<THREE.Color>;
  fogNear: THREE.IUniform<number>;
  fogFar: THREE.IUniform<number>;
}

const DEFAULTS: Required<
  Omit<ToonMaterialOptions, 'accent' | 'tint' | 'shadow' | 'light' | 'specColor'>
> = {
  bands: 3,
  rimStrength: 0.85,
  rimPower: 2.6,
  specStrength: 0.55,
  panelLines: false,
  panelScale: 6,
  grain: 0.12,
  ambient: 0.18,
  flapAmp: 0,
  flapAxis: 0,
  bump: 0,
  bumpScale: 7,
  transparent: false,
  depthWrite: true,
  side: THREE.FrontSide,
  additive: false,
};

function toVec3(rgb: RGB | undefined, fallback: RGB): THREE.Vector3 {
  const c = rgb ?? fallback;
  return new THREE.Vector3(c[0] / 255, c[1] / 255, c[2] / 255);
}

/**
 * Build a toon material. Vertex colors are REQUIRED on the geometry — the
 * shader reads the `color` attribute directly.
 */
export function makeToonMaterial(
  opts: ToonMaterialOptions = {},
  theme: ThemeName = 'blue_void',
): ToonMaterial {
  const o = { ...DEFAULTS, ...opts };
  const th = getTheme(theme);

  const mid = toVec3(opts.tint, [1, 1, 1]);
  const shadow = toVec3(opts.shadow, [0.32, 0.4, 0.72]);
  const light = toVec3(opts.light, [1.06, 1.02, 0.98]);
  const rim = new THREE.Color().setRGB(
    (opts.accent ?? th.accent)[0] / 255,
    (opts.accent ?? th.accent)[1] / 255,
    (opts.accent ?? th.accent)[2] / 255,
  );
  const spec = toVec3(opts.specColor, [255, 248, 232]);

  const mat = new THREE.ShaderMaterial({
    vertexShader: TOON_VERT,
    fragmentShader: TOON_FRAG,
    vertexColors: true,
    // The relief is behind USE_BUMP so that materials without it do not pay
    // for the extra varyings or the noise taps. That costs one extra compiled
    // program variant, which is the right trade: it is a one-off compile and it
    // keeps the per-pixel cost off the two dozen materials that do not want it.
    defines: o.bump > 0 ? { USE_BUMP: '' } : {},
    transparent: o.transparent || o.additive,
    depthWrite: o.additive ? false : o.depthWrite,
    side: o.additive ? THREE.DoubleSide : o.side,
    blending: o.additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    uniforms: {
      uTime: { value: 0 },
      uPulse: { value: 0 },
      uSquash: { value: 0 },
      uFlap: { value: 0 },
      uFlapAmp: { value: o.flapAmp },
      uFlapAxis: { value: o.flapAxis },
      uFlash: { value: 0 },
      uFlashColor: { value: new THREE.Color(1, 1, 1) },
      uEmissive: { value: 0 },
      uOpacity: { value: 1 },
      uDissolve: { value: 0 },
      uDissolveColor: { value: new THREE.Color(1, 0.55, 0.2) },
      uShadowTint: { value: shadow },
      uMidTint: { value: mid },
      uLightTint: { value: light },
      uRimColor: { value: rim },
      uRimStrength: { value: o.rimStrength },
      uRimPower: { value: o.rimPower },
      uSpecColor: { value: spec.multiplyScalar(o.specStrength) },
      uSpecPower: { value: 42 },
      uSpecThreshold: { value: 0.42 },
      uBands: { value: o.bands },
      uAmbient: { value: o.ambient },
      uPanelLines: { value: o.panelLines ? 1 : 0 },
      uPanelScale: { value: o.panelScale },
      uGrain: { value: o.grain },
      uBump: { value: o.bump },
      uBumpScale: { value: o.bumpScale },
      uKeyDir: { value: new THREE.Vector3(-0.45, 0.72, 0.53).normalize() },
      uFillDir: { value: new THREE.Vector3(0.55, -0.35, 0.42).normalize() },
      fogColor: { value: new THREE.Color(0, 0, 0) },
      fogNear: { value: 40 },
      fogFar: { value: 95 },
    },
  }) as ToonMaterial;

  return mat;
}

/** Advance every material registered here so `uTime` stays in sync. */
const registry = new Set<ToonMaterial>();
export function trackToonMaterial(m: ToonMaterial): ToonMaterial {
  registry.add(m);
  return m;
}
export function untrackToonMaterial(m: ToonMaterial): void {
  registry.delete(m);
}
export function tickToonMaterials(t: number): void {
  for (const m of registry) m.uniforms.uTime.value = t;
}
export function disposeTrackedMaterials(): void {
  for (const m of registry) m.dispose();
  registry.clear();
}
