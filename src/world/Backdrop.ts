/**
 * VOID HUNTER 3D — parallax backdrop.
 *
 * The pygame build scrolled three pre-rendered galaxy panels. Here the void is
 * generated in the shader:
 *
 *   - 4 star layers at different depths, speeds and sizes. Scrolling AND
 *     wrapping happen in the vertex shader (`mod`), so tens of thousands of
 *     stars cost nothing on the CPU.
 *   - 3 nebula sheets built from value-noise fbm in the fragment shader, each
 *     scrolling at a different rate for parallax, wrapped seamlessly.
 *   - A soft horizon glow behind the play plane so ships read against it.
 *
 * All of it re-tints from the active palette theme.
 */
import * as THREE from 'three';
import { getTheme, type ThemeName } from '../core/palette';
import { PLAY_HALF_W, PLAY_HALF_H, Z, BACKDROP_COVERAGE } from '../core/settings';

// ---------------------------------------------------------------------------
// Starfield
// ---------------------------------------------------------------------------

const STAR_VERT = /* glsl */ `
precision highp float;

attribute float aY0;      // starting Y
attribute float aSpeed;   // scroll rate multiplier
attribute float aSize;
attribute float aTwinkle; // twinkle phase
attribute vec3  aColor;

uniform float uTime;
uniform float uScroll;
uniform float uRange;
uniform float uPixelRatio;

varying vec3 vColor;
varying float vBright;

void main() {
  // Wrap downward and respawn at the top. mod() keeps this branchless and
  // frame-rate independent.
  float y = mod(aY0 - uScroll * aSpeed + uRange * 0.5, uRange) - uRange * 0.5;

  vec4 mv = modelViewMatrix * vec4(position.x, y, position.z, 1.0);
  gl_Position = projectionMatrix * mv;

  // Twinkle: two detuned sines so it never looks like a metronome.
  float tw = sin(uTime * 1.7 + aTwinkle) * 0.5 + 0.5;
  float tw2 = sin(uTime * 0.61 + aTwinkle * 1.7) * 0.5 + 0.5;
  vBright = 0.55 + 0.45 * (tw * 0.6 + tw2 * 0.4);

  vColor = aColor;
  gl_PointSize = aSize * uPixelRatio * (300.0 / max(-mv.z, 1.0));
  gl_PointSize = clamp(gl_PointSize, 0.6, 26.0);
}
`;

const STAR_FRAG = /* glsl */ `
precision highp float;
varying vec3 vColor;
varying float vBright;

void main() {
  vec2 c = gl_PointCoord - 0.5;
  float d = length(c) * 2.0;
  if (d > 1.0) discard;

  float core = pow(max(0.0, 1.0 - d), 2.4);
  float glow = pow(max(0.0, 1.0 - d), 0.8) * 0.35;
  float a = (core + glow) * vBright;
  if (a < 0.01) discard;

  gl_FragColor = vec4(vColor * a, a);
  #include <colorspace_fragment>
}
`;

interface StarLayer {
  points: THREE.Points;
  material: THREE.ShaderMaterial;
  speed: number;
}

export class Starfield {
  readonly group = new THREE.Group();
  private layers: StarLayer[] = [];
  private scroll = 0;
  /**
   * Vertical wrap span. Scaled with the camera distance: the frustum reaches
   * further into every backdrop layer when the camera pulls back, and an
   * undersized field leaves bare void at the top and bottom of the screen.
   */
  private range = 200 * BACKDROP_COVERAGE;

  constructor(rng: () => number = Math.random, pixelRatio = 1) {
    this.group.name = 'starfield';
    this.group.frustumCulled = false;

    const specs = [
      { count: 1400, z: Z.nebulaMid, size: 0.55, speed: 0.35, spread: 1.5 },
      { count: 1000, z: Z.starfield, size: 0.8, speed: 0.7, spread: 1.35 },
      { count: 520, z: Z.backdrop, size: 1.25, speed: 1.25, spread: 1.2 },
      { count: 180, z: Z.enemy - 3, size: 2.1, speed: 2.1, spread: 1.1 },
    ];

    for (const s of specs) {
      const pos = new Float32Array(s.count * 3);
      const y0 = new Float32Array(s.count);
      const spd = new Float32Array(s.count);
      const siz = new Float32Array(s.count);
      const tw = new Float32Array(s.count);
      const col = new Float32Array(s.count * 3);

      for (let i = 0; i < s.count; i++) {
        pos[i * 3] = (rng() * 2 - 1) * PLAY_HALF_W * 2.4 * s.spread * BACKDROP_COVERAGE;
        pos[i * 3 + 1] = 0;
        pos[i * 3 + 2] = s.z + (rng() * 2 - 1) * 3;
        y0[i] = (rng() * 2 - 1) * this.range * 0.5;
        spd[i] = s.speed * (0.7 + rng() * 0.6);
        siz[i] = s.size * (0.55 + rng() * 0.9);
        tw[i] = rng() * 100;
        col[i * 3] = 1;
        col[i * 3 + 1] = 1;
        col[i * 3 + 2] = 1;
      }

      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      g.setAttribute('aY0', new THREE.BufferAttribute(y0, 1));
      g.setAttribute('aSpeed', new THREE.BufferAttribute(spd, 1));
      g.setAttribute('aSize', new THREE.BufferAttribute(siz, 1));
      g.setAttribute('aTwinkle', new THREE.BufferAttribute(tw, 1));
      g.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
      g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);

      const m = new THREE.ShaderMaterial({
        vertexShader: STAR_VERT,
        fragmentShader: STAR_FRAG,
        transparent: true,
        depthWrite: false,
        depthTest: false,
        blending: THREE.AdditiveBlending,
        uniforms: {
          uTime: { value: 0 },
          uScroll: { value: 0 },
          uRange: { value: this.range },
          uPixelRatio: { value: pixelRatio },
        },
      });

      const p = new THREE.Points(g, m);
      p.frustumCulled = false;
      p.renderOrder = -20;
      this.group.add(p);
      this.layers.push({ points: p, material: m, speed: s.speed });
    }
  }

  setTheme(theme: ThemeName): void {
    const t = getTheme(theme);
    this.group.traverse((o) => {
      const p = o as THREE.Points;
      if (!p.isPoints) return;
      const col = p.geometry.getAttribute('aColor') as THREE.BufferAttribute;
      if (!col) return;
      const arr = col.array as Float32Array;
      for (let i = 0; i < col.count; i++) {
        const c = t.stars[i % t.stars.length];
        arr[i * 3] = c[0] / 255;
        arr[i * 3 + 1] = c[1] / 255;
        arr[i * 3 + 2] = c[2] / 255;
      }
      col.needsUpdate = true;
    });
  }

  setPixelRatio(r: number): void {
    for (const l of this.layers) l.material.uniforms.uPixelRatio.value = r;
  }

  update(dt: number, t: number, speed: number): void {
    this.scroll += dt * speed;
    for (const l of this.layers) {
      l.material.uniforms.uTime.value = t;
      l.material.uniforms.uScroll.value = this.scroll;
    }
  }

  dispose(): void {
    for (const l of this.layers) {
      l.points.geometry.dispose();
      l.material.dispose();
    }
  }
}

// ---------------------------------------------------------------------------
// Nebula sheets
// ---------------------------------------------------------------------------

const NEBULA_VERT = /* glsl */ `
precision highp float;
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const NEBULA_FRAG = /* glsl */ `
precision highp float;

uniform float uTime;
uniform float uScroll;
uniform float uScale;
uniform float uSpeed;
uniform float uOpacity;
uniform float uSeed;
uniform float uWarp;
uniform vec3  uColorA;
uniform vec3  uColorB;
uniform vec3  uColorC;

varying vec2 vUv;

float hash(vec2 p) {
  p = fract(p * vec2(233.34, 851.73));
  p += dot(p, p + 23.45);
  return fract(p.x * p.y);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash(i);
  float b = hash(i + vec2(1.0, 0.0));
  float c = hash(i + vec2(0.0, 1.0));
  float d = hash(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

float fbm(vec2 p) {
  float v = 0.0;
  float amp = 0.5;
  // Rotate between octaves so the noise does not show its grid.
  mat2 rot = mat2(0.8, -0.6, 0.6, 0.8);
  for (int i = 0; i < 5; i++) {
    v += amp * vnoise(p);
    p = rot * p * 2.03 + vec2(uSeed);
    amp *= 0.5;
  }
  return v;
}

void main() {
  // Scroll vertically and wrap over the sheet's 1.0 UV height.
  vec2 uv = vec2(vUv.x, fract(vUv.y - uScroll * uSpeed));

  vec2 p = vec2(uv.x * uScale, uv.y * uScale * 1.6) + vec2(uSeed * 7.0);

  // Domain warp: this is what makes it look like gas rather than smoke.
  vec2 q = vec2(fbm(p + vec2(0.0, uTime * 0.02)), fbm(p + vec2(5.2, 1.3 - uTime * 0.017)));
  vec2 r = vec2(
    fbm(p + uWarp * q + vec2(1.7, 9.2)),
    fbm(p + uWarp * q + vec2(8.3, 2.8))
  );
  float n = fbm(p + uWarp * r);

  // Three-tone ramp across the noise.
  vec3 col = mix(uColorA, uColorB, smoothstep(0.25, 0.62, n));
  col = mix(col, uColorC, smoothstep(0.6, 0.92, n));

  // Soft, irregular alpha so the sheet has no visible edges.
  float a = smoothstep(0.34, 0.78, n);
  // Vignette the sheet horizontally and vertically.
  vec2 d = abs(vUv - 0.5) * 2.0;
  a *= (1.0 - smoothstep(0.55, 1.0, d.x)) * (1.0 - smoothstep(0.6, 1.0, d.y));
  a *= uOpacity;

  if (a < 0.004) discard;
  gl_FragColor = vec4(col * a, a);
  #include <colorspace_fragment>
}
`;

interface NebulaSheet {
  mesh: THREE.Mesh;
  material: THREE.ShaderMaterial;
  speed: number;
}

export class NebulaField {
  readonly group = new THREE.Group();
  private sheets: NebulaSheet[] = [];
  private scroll = 0;

  constructor() {
    this.group.name = 'nebula';
    this.group.frustumCulled = false;

    // Opacities are deliberately low: the nebula is atmosphere, not subject.
    // It must never out-read the ships, or the whole playfield turns to soup.
    const specs = [
      { z: Z.nebulaFar, w: 78, h: 210, scale: 2.2, speed: 0.012, opacity: 0.26, seed: 0.13, warp: 1.6 },
      { z: Z.nebulaMid, w: 60, h: 170, scale: 3.1, speed: 0.026, opacity: 0.2, seed: 0.47, warp: 2.1 },
      { z: Z.nebulaNear, w: 46, h: 140, scale: 4.4, speed: 0.048, opacity: 0.13, seed: 0.81, warp: 2.6 },
    ];

    for (const s of specs) {
      // The sheet grows with the camera distance so the void still fills the
      // frame; `uScale` grows with it so the gas keeps its world-space feature
      // size instead of inflating into big soft blobs.
      const w = s.w * BACKDROP_COVERAGE;
      const h = s.h * BACKDROP_COVERAGE;
      const geo = new THREE.PlaneGeometry(w, h, 1, 1);
      const m = new THREE.ShaderMaterial({
        vertexShader: NEBULA_VERT,
        fragmentShader: NEBULA_FRAG,
        transparent: true,
        depthWrite: false,
        depthTest: false,
        blending: THREE.AdditiveBlending,
        uniforms: {
          uTime: { value: 0 },
          uScroll: { value: 0 },
          uScale: { value: s.scale * BACKDROP_COVERAGE },
          uSpeed: { value: s.speed },
          uOpacity: { value: s.opacity },
          uSeed: { value: s.seed },
          uWarp: { value: s.warp },
          uColorA: { value: new THREE.Color(0.05, 0.08, 0.2) },
          uColorB: { value: new THREE.Color(0.12, 0.2, 0.5) },
          uColorC: { value: new THREE.Color(0.3, 0.5, 0.9) },
        },
      });
      const mesh = new THREE.Mesh(geo, m);
      mesh.position.z = s.z;
      mesh.renderOrder = -30;
      mesh.frustumCulled = false;
      this.group.add(mesh);
      this.sheets.push({ mesh, material: m, speed: s.speed });
    }
  }

  setTheme(theme: ThemeName): void {
    const t = getTheme(theme);
    for (const s of this.sheets) {
      const u = s.material.uniforms;
      const a = t.nebula[0];
      const b = t.nebula[1];
      const c = t.nebula[2] ?? t.accent;
      // Heavily compressed toward the void so the backdrop stays a backdrop.
      u.uColorA.value.setRGB(
        (a[0] / 255) * 0.22,
        (a[1] / 255) * 0.22,
        (a[2] / 255) * 0.30,
      );
      u.uColorB.value.setRGB(
        (b[0] / 255) * 0.42,
        (b[1] / 255) * 0.42,
        (b[2] / 255) * 0.55,
      );
      u.uColorC.value.setRGB(
        (c[0] / 255) * 0.55,
        (c[1] / 255) * 0.55,
        (c[2] / 255) * 0.70,
      );
    }
  }

  update(dt: number, t: number, speed: number): void {
    this.scroll += dt * speed;
    for (const s of this.sheets) {
      s.material.uniforms.uTime.value = t;
      s.material.uniforms.uScroll.value = this.scroll;
      // Slow drift keeps the void alive even when gameplay is frozen.
      s.mesh.position.x = Math.sin(t * 0.07 + s.speed * 40) * 1.6;
    }
  }

  dispose(): void {
    for (const s of this.sheets) {
      s.mesh.geometry.dispose();
      s.material.dispose();
    }
  }
}

// ---------------------------------------------------------------------------
// Composite
// ---------------------------------------------------------------------------

export class Backdrop {
  readonly group = new THREE.Group();
  readonly stars: Starfield;
  readonly nebula: NebulaField;

  constructor(theme: ThemeName = 'blue_void', rng?: () => number, pixelRatio = 1) {
    this.stars = new Starfield(rng, pixelRatio);
    this.nebula = new NebulaField();
    this.group.name = 'backdrop';
    this.group.add(this.nebula.group, this.stars.group);
    this.setTheme(theme);
  }

  setTheme(theme: ThemeName): void {
    this.stars.setTheme(theme);
    this.nebula.setTheme(theme);
  }

  setPixelRatio(r: number): void {
    this.stars.setPixelRatio(r);
  }

  /** @param scrollSpeed world units per second. */
  update(dt: number, t: number, scrollSpeed: number): void {
    this.nebula.update(dt, t, scrollSpeed);
    this.stars.update(dt, t, scrollSpeed);
  }

  dispose(): void {
    this.stars.dispose();
    this.nebula.dispose();
  }
}

export { PLAY_HALF_W, PLAY_HALF_H };
