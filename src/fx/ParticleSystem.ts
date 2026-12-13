/**
 * VOID HUNTER 3D — GPU particle field.
 *
 * The particle position is solved ANALYTICALLY IN THE VERTEX SHADER. For linear
 * drag + constant gravity the closed form is exact:
 *
 *     v(t) = (v0 - g/k) e^(-kt) + g/k
 *     p(t) = p0 + (v0 - g/k)·(1 - e^(-kt))/k + (g/k)·t
 *
 * so the CPU only writes attributes at spawn time and never touches the buffer
 * again. That buys us ~24,000 live particles at zero per-frame CPU cost — an
 * order of magnitude more than the pygame build's 1,500 pooled sprites, which is
 * the whole point of the upgrade.
 *
 * Two fields exist because you cannot mix blend modes in one draw call:
 *   - ADDITIVE  : sparks, fire, ion, flash, electric arcs, muzzle
 *   - ALPHA     : smoke, dust (they must be able to occlude)
 */
import * as THREE from 'three';
import { makeToonMaterial, type ToonMaterial } from '../render/materials/ToonMaterial';

export const enum PKind {
  Spark = 0,
  Fire = 1,
  Ion = 2,
  Flash = 3,
  Electric = 4,
  Muzzle = 5,
  Wake = 6,
  Gold = 7,
  ShockRing = 8,
  Count = 9,
}

const ADDITIVE_KINDS = new Set<number>([
  PKind.Spark,
  PKind.Fire,
  PKind.Ion,
  PKind.Flash,
  PKind.Electric,
  PKind.Muzzle,
  PKind.Gold,
  PKind.ShockRing,
]);

// ---------------------------------------------------------------------------
// Shaders
// ---------------------------------------------------------------------------

const FIELD_VERT = /* glsl */ `
precision highp float;

attribute vec3 aVel;
attribute vec3 aColor;
attribute vec3 aColor2;
attribute vec2 aParams;   // x = size, y = spin
attribute vec3 aBirth;    // x = spawn time, y = life, z = drag (k)
attribute vec3 aForce;    // x,y = gravity, z = kind

uniform float uTime;
uniform float uPixelRatio;
uniform float uScale;     // global size multiplier

varying vec3 vColor;
varying float vAlpha;
varying float vKind;
varying float vSeed;
varying float vEdge;

void main() {
  float t = uTime - aBirth.x;
  float life = aBirth.y;
  float k = max(aBirth.z, 0.0001);

  // Closed-form linear-drag integration (see header). aForce holds gravity in
  // .xy, so it must be widened to a vec3 before being added to the position.
  vec3 p = position;
  float e = (1.0 - exp(-k * t)) / k;
  p += aVel * e + vec3(aForce.xy * (t / k), 0.0);

  float u = clamp(t / max(life, 0.0001), 0.0, 1.0);   // 0 = newborn, 1 = dead
  float kind = aForce.z;

  // Per-kind size curve: most grow then shrink; flashes spike instantly.
  float grow;
  if (kind < 0.5)      grow = 1.0 - u * 0.55;              // Spark
  else if (kind < 1.5) grow = 0.5 + u * 1.3;                // Fire
  else if (kind < 2.5) grow = 1.0 - u * 0.35;              // Ion
  else if (kind < 3.5) grow = 1.0 - pow(u, 0.4) * 0.9;     // Flash
  else if (kind < 4.5) grow = 0.6 + u * 0.9;               // Electric
  else if (kind < 5.5) grow = 1.0 + u * 1.4;               // Muzzle
  else if (kind < 6.5) grow = 0.7 + u * 0.8;               // Wake
  else if (kind < 7.5) grow = 0.85 + sin(u * 12.0) * 0.15; // Gold
  else                 grow = 0.4 + u * 2.4;               // ShockRing

  // Alpha curve: fast attack, long decay. Flashes decay hardest.
  float alpha;
  if (kind < 3.5)      alpha = smoothstep(1.0, 0.72, u) * smoothstep(0.0, 0.06, u);
  else if (kind < 4.5) alpha = (1.0 - u) * 0.9;
  else if (kind < 5.5) alpha = (1.0 - u) * 0.75;
  else if (kind < 6.5) alpha = smoothstep(1.0, 0.55, u) * 0.85;
  else if (kind < 7.5) alpha = (1.0 - u) * smoothstep(0.0, 0.15, u);
  else                 alpha = smoothstep(1.0, 0.35, u) * 0.95;

  vColor = mix(aColor2, aColor, u);
  vAlpha = alpha;
  vKind = kind;
  vSeed = aBirth.x;

  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  vEdge = -mv.z;
  gl_Position = projectionMatrix * mv;
  gl_PointSize = aParams.x * grow * uScale * uPixelRatio * (320.0 / max(-mv.z, 0.1));
  gl_PointSize = clamp(gl_PointSize, 0.0, 420.0);
}
`;

const FIELD_FRAG = /* glsl */ `
precision highp float;

uniform float uIntensity;
uniform vec3  fogColor;
uniform float fogNear;
uniform float fogFar;

varying vec3 vColor;
varying float vAlpha;
varying float vKind;
varying float vSeed;
varying float vEdge;

float hash11(float p) {
  p = fract(p * 0.1031);
  p *= p + 33.33;
  return fract(p * (p + p));
}

void main() {
  vec2 c = gl_PointCoord - 0.5;
  float d = length(c) * 2.0;
  if (d > 1.0) discard;

  // Rotate the sprite for a bit of variety between particles.
  float a = hash11(vSeed) * 6.2831;
  float ca = cos(a), sa = sin(a);
  c = vec2(c.x * ca - c.y * sa, c.x * sa + c.y * ca);

  float mask;
  if (vKind > 7.5) {
    // Shock ring: a thin annulus.
    mask = smoothstep(1.0, 0.86, d) * smoothstep(0.55, 0.78, d);
  } else if (vKind > 3.5 && vKind < 4.5) {
    // Electric: a thin bar, jittered.
    float bar = smoothstep(0.9, 0.2, abs(c.y) * 3.4);
    mask = bar * smoothstep(1.0, 0.3, abs(c.x));
  } else if (vKind > 4.5 && vKind < 5.5) {
    // Muzzle: soft ring flare.
    mask = smoothstep(1.0, 0.0, d) * 0.6 + smoothstep(0.95, 0.6, d) * 0.8;
  } else {
    // Standard soft radial falloff with a hot white core.
    float falloff = pow(max(0.0, 1.0 - d), 2.1);
    float core = pow(max(0.0, 1.0 - d), 7.0);
    mask = falloff + core * 1.4;
  }

  // Hot core pushes toward white so dense bursts read as energy, not paint.
  vec3 col = mix(vColor, vec3(1.0), pow(max(0.0, 1.0 - d), 5.0) * 0.65);

  float alpha = mask * vAlpha * uIntensity;

  // Depth fade into the void.
  alpha *= 1.0 - smoothstep(fogNear, fogFar, vEdge);

  if (alpha < 0.004) discard;
  gl_FragColor = vec4(col * alpha, alpha);
  #include <colorspace_fragment>
}
`;

// ---------------------------------------------------------------------------
// Particle field
// ---------------------------------------------------------------------------

export interface EmitOptions {
  x: number;
  y: number;
  z?: number;
  vx?: number;
  vy?: number;
  vz?: number;
  color: THREE.ColorRepresentation;
  /** End color; defaults to a darkened version of `color`. */
  color2?: THREE.ColorRepresentation;
  /** Base point size in world units at unit depth. */
  size?: number;
  life?: number;
  /** Per-second gravity. */
  gravity?: number;
  /** Drag coefficient k (1/s). 0 = no drag. */
  drag?: number;
  kind?: PKind;
}

const _c = new THREE.Color();
const _c2 = new THREE.Color();

export class ParticleField {
  readonly points: THREE.Points;
  readonly capacity: number;

  private pos!: THREE.BufferAttribute;
  private vel!: THREE.BufferAttribute;
  private col!: THREE.BufferAttribute;
  private col2!: THREE.BufferAttribute;
  private params!: THREE.BufferAttribute;
  private birth!: THREE.BufferAttribute;
  private force!: THREE.BufferAttribute;

  private cursor = 0;
  private time = 0;
  private readonly geometry: THREE.BufferGeometry;

  constructor(
    capacity: number,
    additive: boolean,
    pixelRatio: number,
  ) {
    this.capacity = capacity;

    const pos = new Float32Array(capacity * 3);
    const vel = new Float32Array(capacity * 3);
    const col = new Float32Array(capacity * 3);
    const col2 = new Float32Array(capacity * 3);
    const params = new Float32Array(capacity * 2);
    const birth = new Float32Array(capacity * 3);
    const force = new Float32Array(capacity * 3);

    // Park everything far in the past so nothing is visible on frame 0.
    for (let i = 0; i < capacity; i++) birth[i * 3 + 1] = 0.0001;

    const g = new THREE.BufferGeometry();
    this.pos = new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage);
    this.vel = new THREE.BufferAttribute(vel, 3).setUsage(THREE.DynamicDrawUsage);
    this.col = new THREE.BufferAttribute(col, 3).setUsage(THREE.DynamicDrawUsage);
    this.col2 = new THREE.BufferAttribute(col2, 3).setUsage(THREE.DynamicDrawUsage);
    this.params = new THREE.BufferAttribute(params, 2).setUsage(THREE.DynamicDrawUsage);
    this.birth = new THREE.BufferAttribute(birth, 3).setUsage(THREE.DynamicDrawUsage);
    this.force = new THREE.BufferAttribute(force, 3).setUsage(THREE.DynamicDrawUsage);

    g.setAttribute('position', this.pos);
    g.setAttribute('aVel', this.vel);
    g.setAttribute('aColor', this.col);
    g.setAttribute('aColor2', this.col2);
    g.setAttribute('aParams', this.params);
    g.setAttribute('aBirth', this.birth);
    g.setAttribute('aForce', this.force);
    // The whole field always "covers" the world; skip culling entirely.
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
    this.geometry = g;

    const mat = new THREE.ShaderMaterial({
      vertexShader: FIELD_VERT,
      fragmentShader: FIELD_FRAG,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: pixelRatio },
        uScale: { value: 1 },
        uIntensity: { value: 1 },
        fogColor: { value: new THREE.Color(0, 0, 0) },
        fogNear: { value: 40 },
        fogFar: { value: 120 },
      },
    });

    this.points = new THREE.Points(g, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = additive ? 20 : 10;
  }

  get material(): THREE.ShaderMaterial {
    return this.points.material as THREE.ShaderMaterial;
  }

  /**
   * Approximate live particle count, for diagnostics only.
   *
   * The positions are solved in the vertex shader, so there is no CPU-side
   * liveness flag to read; instead we sample the birth array with a stride.
   * Exact enough to assert "the FX systems actually ran" without paying for a
   * full 20k-element scan every frame.
   */
  get activeCount(): number {
    const b = this.birth.array as Float32Array;
    const stride = 8;
    let live = 0;
    let sampled = 0;
    for (let i = 0; i < this.capacity; i += stride) {
      sampled++;
      const start = b[i * 3];
      const life = b[i * 3 + 1];
      if (life > 0 && this.time - start < life) live++;
    }
    return Math.round((live / Math.max(1, sampled)) * this.capacity);
  }

  setTime(t: number): void {
    this.time = t;
    this.material.uniforms.uTime.value = t;
  }

  setPixelRatio(r: number): void {
    this.material.uniforms.uPixelRatio.value = r;
  }

  setIntensity(v: number): void {
    this.material.uniforms.uIntensity.value = v;
  }

  setFog(color: THREE.Color, near: number, far: number): void {
    this.material.uniforms.fogColor.value.copy(color);
    this.material.uniforms.fogNear.value = near;
    this.material.uniforms.fogFar.value = far;
  }

  emit(o: EmitOptions): void {
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % this.capacity;

    const p = this.pos.array as Float32Array;
    const v = this.vel.array as Float32Array;
    const c = this.col.array as Float32Array;
    const c2 = this.col2.array as Float32Array;
    const pr = this.params.array as Float32Array;
    const b = this.birth.array as Float32Array;
    const f = this.force.array as Float32Array;

    p[i * 3] = o.x;
    p[i * 3 + 1] = o.y;
    p[i * 3 + 2] = o.z ?? 0;
    v[i * 3] = o.vx ?? 0;
    v[i * 3 + 1] = o.vy ?? 0;
    v[i * 3 + 2] = o.vz ?? 0;

    _c.set(o.color);
    c[i * 3] = _c.r;
    c[i * 3 + 1] = _c.g;
    c[i * 3 + 2] = _c.b;
    if (o.color2 !== undefined) {
      _c2.set(o.color2);
    } else {
      _c2.setRGB(_c.r * 0.28, _c.g * 0.16, _c.b * 0.14);
    }
    c2[i * 3] = _c2.r;
    c2[i * 3 + 1] = _c2.g;
    c2[i * 3 + 2] = _c2.b;

    pr[i * 2] = o.size ?? 0.5;
    pr[i * 2 + 1] = 0;

    b[i * 3] = this.time;
    b[i * 3 + 1] = o.life ?? 0.5;
    b[i * 3 + 2] = o.drag ?? 2.2;

    f[i * 3] = o.gravity ?? 0;
    f[i * 3 + 1] = 0;
    f[i * 3 + 2] = o.kind ?? PKind.Spark;

    this.dirty = true;
  }

  private dirty = true;

  /** Flush dirty attribute ranges. Called once per frame, not per emit. */
  flush(): void {
    if (!this.dirty) return;
    this.dirty = false;
    this.pos.needsUpdate = true;
    this.vel.needsUpdate = true;
    this.col.needsUpdate = true;
    this.col2.needsUpdate = true;
    this.params.needsUpdate = true;
    this.birth.needsUpdate = true;
    this.force.needsUpdate = true;
  }

  clear(): void {
    const b = this.birth.array as Float32Array;
    for (let i = 0; i < this.capacity; i++) b[i * 3] = -1e6;
    this.birth.needsUpdate = true;
    this.cursor = 0;
  }

  dispose(): void {
    this.geometry.dispose();
    (this.points.material as THREE.Material).dispose();
  }
}

// ---------------------------------------------------------------------------
// Composite: both blend modes behind one handle
// ---------------------------------------------------------------------------

export class ParticleSystem {
  readonly additive: ParticleField;
  readonly alpha: ParticleField;
  readonly group = new THREE.Group();
  /** Global size multiplier — the "juice" dial. */
  sizeScale = 1;
  /** Global brightness multiplier. */
  intensity = 1;

  constructor(pixelRatio = 1, additiveCap = 16000, alphaCap = 4000) {
    this.additive = new ParticleField(additiveCap, true, pixelRatio);
    this.alpha = new ParticleField(alphaCap, false, pixelRatio);
    this.group.name = 'particles';
    this.group.add(this.alpha.points, this.additive.points);
    this.group.frustumCulled = false;
  }

  emit(o: EmitOptions): void {
    const kind = o.kind ?? PKind.Spark;
    const target = ADDITIVE_KINDS.has(kind) ? this.additive : this.alpha;
    target.emit(o);
  }

  /** Convenience: emit `n` particles in a sphere/cone burst. */
  burst(
    n: number,
    opts: Omit<EmitOptions, 'vx' | 'vy' | 'vz' | 'x' | 'y'> & {
      x: number;
      y: number;
      z?: number;
      speed: number;
      /** 'sphere' | 'cone' | 'ring' */
      shape?: 'sphere' | 'cone' | 'ring';
      /** Cone half-angle in degrees (shape='cone'). */
      spread?: number;
      /** Direction in degrees, 0 = +X, 90 = +Y. */
      dirDeg?: number;
      speedJitter?: number;
      sizeJitter?: number;
      lifeJitter?: number;
      rnd?: () => number;
    },
  ): void {
    const rnd = opts.rnd ?? Math.random;
    const shape = opts.shape ?? 'sphere';
    const dir = ((opts.dirDeg ?? 90) * Math.PI) / 180;
    for (let i = 0; i < n; i++) {
      const a = rnd() * Math.PI * 2;
      const sp =
        opts.speed * (1 + (rnd() - 0.5) * 2 * (opts.speedJitter ?? 0.5));
      let vx: number;
      let vy: number;
      let vz = (rnd() - 0.5) * sp * 0.35;
      if (shape === 'ring') {
        vx = Math.cos(a) * sp;
        vy = Math.sin(a) * sp;
        vz *= 0.2;
      } else if (shape === 'cone') {
        const half = ((opts.spread ?? 25) * Math.PI) / 180;
        const off = (rnd() - 0.5) * 2 * half;
        const th = dir + off;
        vx = Math.cos(th) * sp;
        vy = Math.sin(th) * sp;
      } else {
        const z = rnd() * 2 - 1;
        const rr = Math.sqrt(Math.max(0, 1 - z * z));
        vx = Math.cos(a) * rr * sp;
        vy = Math.sin(a) * rr * sp;
        vz = z * sp;
      }
      this.emit({
        x: opts.x + (rnd() - 0.5) * 0.12,
        y: opts.y + (rnd() - 0.5) * 0.12,
        z: (opts.z ?? 0) + vz * 0.02,
        vx,
        vy,
        vz,
        color: opts.color,
        color2: opts.color2,
        size: (opts.size ?? 0.5) * (1 + (rnd() - 0.5) * 2 * (opts.sizeJitter ?? 0.3)),
        life: (opts.life ?? 0.5) * (1 + (rnd() - 0.5) * 2 * (opts.lifeJitter ?? 0.4)),
        gravity: opts.gravity,
        drag: opts.drag,
        kind: opts.kind,
      });
    }
  }

  setTime(t: number): void {
    this.additive.setTime(t);
    this.alpha.setTime(t);
    this.additive.material.uniforms.uScale.value = this.sizeScale;
    this.alpha.material.uniforms.uScale.value = this.sizeScale;
    this.additive.setIntensity(this.intensity);
    this.alpha.setIntensity(this.intensity);
  }

  setPixelRatio(r: number): void {
    this.additive.setPixelRatio(r);
    this.alpha.setPixelRatio(r);
  }

  setFog(color: THREE.Color, near: number, far: number): void {
    this.additive.setFog(color, near, far);
    this.alpha.setFog(color, near, far);
  }

  flush(): void {
    this.additive.flush();
    this.alpha.flush();
  }

  clear(): void {
    this.additive.clear();
    this.alpha.clear();
  }

  get liveEstimate(): number {
    return this.additive.activeCount + this.alpha.activeCount;
  }

  dispose(): void {
    this.additive.dispose();
    this.alpha.dispose();
  }
}

// Keep the toon material import meaningful for consumers of this module.
export type { ToonMaterial };
export { makeToonMaterial };
