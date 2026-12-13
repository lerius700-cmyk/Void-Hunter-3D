/**
 * VOID HUNTER 3D — frame-animated explosion sprites.
 *
 * The particle explosions this replaces could only ever be a *cloud*: N
 * independent dots, each on its own ballistic path. A drawn explosion reads
 * because it has a **silhouette** that changes from frame to frame — the core
 * contracts while the fireball expands, the edge tears into lobes, the ring
 * races ahead. That shape progression is the one thing per-particle
 * integration cannot fake at a low particle count.
 *
 * So the fireball is a frame animation: `FRAMES` cells in one atlas, one quad
 * per explosion, frame index a function of age. The atlas is *generated at
 * boot into a canvas* rather than shipped as a PNG, which keeps the "no
 * assets, 0 external references, 706 KB single file" property intact. See
 * `buildAtlas` for the one place to swap in an authored atlas.
 *
 * Integration is analytic, like `ParticleSystem`: the per-instance attributes
 * are written only on spawn and a frame advances exactly one float uniform.
 * 96 instances, one draw call, no CPU.
 *
 * Only the fireball and smoke layers come from here. The shock ring, core
 * flash, shrapnel and embers stay particles — they are already geometric, and
 * the layering is what makes a kill read as an event rather than a sprite
 * disappearing.
 */
import * as THREE from 'three';

/** Frames per atlas. 12 reads as ~25 fps of animation, right for fire. */
const FRAMES = 12;
const COLS = 4;
const ROWS = 3;
/** Atlas cell size in px. 256 keeps the lobe edges from looking chewed. */
const CELL = 256;

// ---------------------------------------------------------------------------
// Atlas
// ---------------------------------------------------------------------------

/** Deterministic RNG: an explosion must not differ between runs or screenshots. */
function lcg(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * Paint the explosion atlas: one complete frame per cell, authored at the
 * centre of its cell and sized to fill it, so the quad needs no per-frame
 * padding maths.
 *
 * The palette is baked (white-hot core → yellow → orange → deep red → dim
 * ember) and the instance tint is mixed in at draw time. That is why the core
 * is kept near-white: a tint multiplied straight through would turn a red
 * enemy's core into a flat red blob and lose the hot read.
 *
 * Swapping in an authored PNG atlas is a one-function change — return the
 * loaded texture from here instead of the canvas, keeping FRAMES/COLS/ROWS in
 * sync with its layout.
 */
function buildAtlas(): HTMLCanvasElement {
  const cv = document.createElement('canvas');
  cv.width = COLS * CELL;
  cv.height = ROWS * CELL;
  const g = cv.getContext('2d');
  if (!g) return cv;
  const rnd = lcg(0x5eed1e);
  const c = CELL / 2;

  for (let i = 0; i < FRAMES; i++) {
    const t = i / (FRAMES - 1);
    const ox = (i % COLS) * CELL + c;
    const oy = Math.floor(i / COLS) * CELL + c;

    // Expansion: fast off the mark, then saturating. A linear radius makes the
    // first frames read as a growing ball; this reads as a detonation.
    const grow = 1 - Math.pow(1 - t, 2.4);
    const r = c * (0.1 + 0.82 * grow);
    // The core is a small hot heart that CONTRACTS while the fireball expands.
    // That opposition is most of what separates an explosion from a zoom — but
    // it has to stay small. An earlier pass had it at 0.62r and additive
    // blending plus bloom then saturated the whole middle to white, which ate
    // the lobed silhouette the frames exist to provide.
    const coreR = r * (0.34 - 0.26 * t);
    const heat = 1 - t;

    g.save();
    g.translate(ox, oy);
    // A little spin per frame so consecutive frames are not a pure scale-up.
    g.rotate(t * 0.5 + rnd() * 0.12);
    g.globalCompositeOperation = 'lighter';

    // NOTE: no shock ring in the atlas. The playfield already has two — the
    // Shockwave mesh and the ShockRing particle kind — and a third one drawn
    // as a hairline stroke at this radius reads as a HUD circle, not a blast.
    // The atlas is the fire; the rings stay geometric.

    // --- Fireball: a lobed path, not a circle. Sampled densely and joined
    // with straight segments rather than driven with quadratic curves through
    // control points: a curve whose control points sit ON the lobe radius
    // leaves a cusp at every one, which at 256 px reads as a faceted polygon.
    // 44 chords over a ~200 px diameter is ~5 px per segment — smooth, and the
    // code is shorter.
    //
    // The lobe spectrum matters as much as the sampling. A fixed set of
    // harmonic frequencies (3, 7, 11) produces evenly spaced petals, and the
    // result reads as a flower rather than fire. So the base term carries the
    // gross shape and a handful of randomly-phased terms per frame add the
    // irregularity. `rnd` is seeded, so the sequence is still reproducible.
    const spin = t * 2.1;
    const N = 44;
    const wob: { f: number; a: number; p: number }[] = [];
    for (let k = 0; k < 4; k++) {
      wob.push({ f: 2 + Math.floor(rnd() * 5), a: 0.04 + rnd() * 0.1, p: rnd() * Math.PI * 2 });
    }
    const lobe = (a: number) => {
      let rr = 0.8 + 0.15 * Math.sin(2 * a + spin);
      for (const w of wob) rr += w.a * Math.sin(w.f * a + w.p + spin * 0.6);
      return r * rr;
    };
    g.beginPath();
    for (let k = 0; k <= N; k++) {
      const a = (k / N) * Math.PI * 2;
      const rr = lobe(a);
      const px = Math.cos(a) * rr;
      const py = Math.sin(a) * rr;
      if (k === 0) g.moveTo(px, py);
      else g.lineTo(px, py);
    }
    g.closePath();

    const fill = g.createRadialGradient(0, 0, 0, 0, 0, r);
    // Never fully opaque: additive blending plus the bloom pass will add this
    // on top of itself, so an alpha of 1 here lands as a flat white hole.
    const body = 0.3 + 0.42 * heat;
    fill.addColorStop(0, `rgba(255, 250, 235, ${body})`);
    fill.addColorStop(0.22, `rgba(255, ${(200 + 45 * heat) | 0}, 120, ${body * 0.92})`);
    fill.addColorStop(0.55, `rgba(${(255 * (0.7 + 0.3 * heat)) | 0}, ${(110 + 70 * heat) | 0}, 40, ${body * 0.66})`);
    // The rim falls to nothing, so the lobe edge is a soft silhouette instead
    // of a cut-out disc.
    fill.addColorStop(1, 'rgba(110, 24, 8, 0)');
    g.fillStyle = fill;
    g.fill();

    // --- Hot core on top: small, shrinking, cooling to ember.
    if (coreR > 0.5) {
      const cg = g.createRadialGradient(0, 0, 0, 0, 0, coreR);
      const cc = (0.25 + 0.5 * heat) * heat;
      cg.addColorStop(0, `rgba(255, 255, 250, ${cc})`);
      cg.addColorStop(0.6, `rgba(255, 234, 180, ${cc * 0.55})`);
      cg.addColorStop(1, 'rgba(255, 170, 80, 0)');
      g.fillStyle = cg;
      g.beginPath();
      g.arc(0, 0, coreR, 0, Math.PI * 2);
      g.fill();
    }

    // NOTE: no ember filaments and no shock ring in the atlas. Both were tried
    // and both read wrong: an even ring of straight strokes came out as a
    // compass rose, and the playfield already has two shockwaves of its own
    // (the Shockwave mesh and the ShockRing particle kind) — a third hairline
    // circle at this radius just looked like a HUD element. Embers are
    // `PKind.Ion` ballistic points, which is what embers actually are. The
    // atlas is the fire; everything else stays geometric.
    g.restore();
  }
  return cv;
}

// ---------------------------------------------------------------------------
// Shader
// ---------------------------------------------------------------------------

const VERT = /* glsl */ `
precision highp float;

attribute vec3 aPos;   // world position of the quad centre
attribute vec4 aAnim;  // x: spawn time, y: duration, z: delay, w: unused
attribute vec4 aCfg;   // x: size, y: rotation, z: peak alpha, w: mirror x
attribute vec3 aTint;  // hull colour, mixed into the baked fire palette

uniform float uTime;
uniform float uFrames;
uniform vec2 uGrid;

varying vec2 vUv;
varying vec3 vTint;
varying float vAlpha;

void main() {
  float t = (uTime - aAnim.x - aAnim.z) / max(aAnim.y, 1e-3);

  if (t < 0.0 || t > 1.0) {
    // Retired. Collapse the quad: no fragments to shade, and the varying
    // values are zeroed so a stale interpolation can never leak.
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    vUv = vec2(0.0);
    vTint = vec3(0.0);
    vAlpha = 0.0;
    return;
  }

  // Frame as a function of age. Clamped, never wrapped: a wrap would pop the
  // sprite back to frame 0 mid-fade.
  float fi = min(floor(t * uFrames), uFrames - 1.0);
  vec2 cell = 1.0 / uGrid;
  float ci = mod(fi, uGrid.x);
  float ri = floor(fi / uGrid.x);

  // CanvasTexture flips Y on upload, so V counts up from the canvas BOTTOM and
  // atlas row 0 (painted at the top) occupies the TOP V range.
  vec2 lo = vec2(ci * cell.x, 1.0 - (ri + 1.0) * cell.y);
  // Inset by 0.2% of a cell: linear filtering plus bloom otherwise bleeds the
  // neighbouring cell's hot core in at the seams.
  vec2 uv = lo + (0.002 + uv * 0.996) * cell;
  uv.x = mix(uv.x, lo.x + cell.x - (uv.x - lo.x), aCfg.w);

  vUv = uv;
  vTint = aTint;
  // The atlas carries the birth; the shader only has to retire the tail.
  vAlpha = aCfg.z * (1.0 - smoothstep(0.5, 1.0, t));

  // The sprite lives in the play plane and spins in its own plane, matching
  // how the projectiles and the laser beam are placed.
  float s = aCfg.x;
  float c = cos(aCfg.y);
  float sn = sin(aCfg.y);
  vec2 lp = vec2(position.x * c - position.y * sn, position.x * sn + position.y * c) * s;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(aPos + vec3(lp, 0.0), 1.0);
}
`;

const FRAG = /* glsl */ `
precision highp float;

uniform sampler2D uAtlas;
uniform float uIntensity;
uniform float uTintMix;

varying vec2 vUv;
varying vec3 vTint;
varying float vAlpha;

void main() {
  if (vAlpha <= 0.001) discard;
  vec4 tex = texture2D(uAtlas, vUv);
  // The palette is baked; the hull tint is mixed in rather than multiplied
  // straight through, so a red enemy tints the fire without flattening the
  // white-hot core.
  vec3 col = mix(tex.rgb, tex.rgb * vTint, uTintMix);
  // Additive blending is src*srcAlpha + dst, so alpha carries the mask and the
  // rgb stays the colour — the same shape the star and bullet shaders use.
  gl_FragColor = vec4(col * uIntensity, tex.a * vAlpha);
  #include <colorspace_fragment>
}
`;

// ---------------------------------------------------------------------------
// System
// ---------------------------------------------------------------------------

export interface BoomOpts {
  x: number;
  y: number;
  z?: number;
  /**
   * World size of the quad. The painted frame fills its cell, so the visible
   * fireball lands near this: ~1.6 a scout, ~5 a heavy, ~14 a boss.
   */
  size: number;
  /** Duration in seconds. */
  duration: number;
  /** Seconds to wait before the animation starts — smoke lags the fire. */
  delay?: number;
  /** Peak alpha, 0..1. */
  alpha?: number;
  /** Starting rotation in radians. */
  rotation?: number;
  /** Hull colour, mixed into the baked fire palette. */
  color?: THREE.Color;
  /** Mirror horizontally: cheap shape variety between explosions. */
  flip?: boolean;
}

export class ExplosionSprites {
  readonly group = new THREE.Group();
  readonly capacity: number;
  readonly frames = FRAMES;

  private mesh: THREE.InstancedMesh;
  private material: THREE.ShaderMaterial;
  private texture: THREE.Texture;
  private aPos: THREE.InstancedBufferAttribute;
  private aAnim: THREE.InstancedBufferAttribute;
  private aCfg: THREE.InstancedBufferAttribute;
  private aTint: THREE.InstancedBufferAttribute;
  private cursor = 0;
  private time = 0;

  constructor(capacity = 96) {
    this.capacity = capacity;
    this.group.name = 'explosion-sprites';
    this.group.frustumCulled = false;

    const cv = buildAtlas();
    this.texture = new THREE.CanvasTexture(cv);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.minFilter = THREE.LinearFilter;
    this.texture.magFilter = THREE.LinearFilter;
    // No mipmaps: the atlas is 4x3 and every explosion is near screen size, so
    // the mip chain would only cost memory and blur the hot core.
    this.texture.generateMipmaps = false;
    this.texture.needsUpdate = true;

    this.material = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uAtlas: { value: this.texture },
        uTime: { value: 0 },
        uFrames: { value: FRAMES },
        uGrid: { value: new THREE.Vector2(COLS, ROWS) },
        // Additive on top of a bloom pass: 1.0 here already saturates the core.
        uIntensity: { value: 0.85 },
        uTintMix: { value: 0.55 },
      },
    });

    const geo = new THREE.PlaneGeometry(1, 1);
    this.aPos = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
    this.aAnim = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
    this.aCfg = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
    this.aTint = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
    for (const a of [this.aPos, this.aAnim, this.aCfg, this.aTint]) {
      a.setUsage(THREE.DynamicDrawUsage);
    }
    geo.setAttribute('aPos', this.aPos);
    geo.setAttribute('aAnim', this.aAnim);
    geo.setAttribute('aCfg', this.aCfg);
    geo.setAttribute('aTint', this.aTint);

    this.mesh = new THREE.InstancedMesh(geo, this.material, capacity);
    this.mesh.frustumCulled = false;
    // Between the shared and additive VFX layers: over the ships, under the
    // projectiles — the same slot the particle kinds it replaces occupied.
    this.mesh.renderOrder = 13;
    this.group.add(this.mesh);

    this.clear();
  }

  /** Live instances, for the debug probe. O(capacity), so not for the hot path. */
  get aliveCount(): number {
    let n = 0;
    for (let i = 0; i < this.capacity; i++) {
      const t = (this.time - this.aAnim.getX(i) - this.aAnim.getZ(i)) / this.aAnim.getY(i);
      if (t >= 0 && t <= 1) n++;
    }
    return n;
  }

  /**
   * Start one explosion. Cheap enough for a `burst` loop; the cursor wraps, so
   * under pressure the newest animation evicts the oldest — the right thing to
   * drop, since the detonation the player is looking at matters more than a
   * stale ember puff.
   */
  spawn(o: BoomOpts): void {
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % this.capacity;
    const c = o.color;
    this.aPos.setXYZ(i, o.x, o.y, o.z ?? 0);
    this.aAnim.setXYZW(i, this.time, Math.max(0.016, o.duration), o.delay ?? 0, 0);
    this.aCfg.setXYZW(i, o.size, o.rotation ?? 0, o.alpha ?? 1, o.flip ? 1 : 0);
    this.aTint.setXYZ(i, c ? c.r : 1, c ? c.g : 1, c ? c.b : 1);
    this.aPos.needsUpdate = true;
    this.aAnim.needsUpdate = true;
    this.aCfg.needsUpdate = true;
    this.aTint.needsUpdate = true;
  }

  /**
   * One float per frame. The per-instance state was all written at spawn, so
   * there is nothing to integrate here.
   */
  update(_dt: number, t: number): void {
    this.time = t;
    this.material.uniforms.uTime.value = t;
  }

  clear(): void {
    // Spawn far in the past: every slot reads as finished, and nothing divides
    // by a zero duration.
    for (let i = 0; i < this.capacity; i++) {
      this.aPos.setXYZ(i, 0, 0, 0);
      this.aAnim.setXYZW(i, -1000, 1, 0, 0);
      this.aCfg.setXYZW(i, 0, 0, 0, 0);
      this.aTint.setXYZ(i, 1, 1, 1);
    }
    this.aPos.needsUpdate = true;
    this.aAnim.needsUpdate = true;
    this.aCfg.needsUpdate = true;
    this.aTint.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.material.dispose();
    this.texture.dispose();
  }
}
