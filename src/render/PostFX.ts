/**
 * VOID HUNTER 3D — post-processing stack.
 *
 *   RenderPass  ->  UnrealBloom  ->  GradePass  ->  OutputPass
 *
 * The grade pass is where the "polished" feel comes from. Chromatic aberration
 * and vignette are what stop a WebGL game from looking like untextured
 * primitives, and both are driven by *game state* (trauma, damage, boss phase)
 * rather than being constant wallpaper.
 *
 * Everything is optional: `setEnabled(false)` drops back to a direct render for
 * low-end GPUs, and the game keeps working.
 */
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { getTheme, type ThemeName } from '../core/palette';

// ---------------------------------------------------------------------------
// Grade / aberration / vignette / grain
// ---------------------------------------------------------------------------

const GradeShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uTime: { value: 0 },
    uResolution: { value: new THREE.Vector2(1, 1) },

    // Game-state driven
    uAberration: { value: 0 },
    uVignette: { value: 0.35 },
    uDamage: { value: 0 },
    uFlash: { value: 0 },
    uDesat: { value: 0 },
    uScanline: { value: 0.05 },

    // Theme grade
    uLift: { value: new THREE.Color(0.01, 0.012, 0.03) },
    uGain: { value: new THREE.Color(1.02, 1.0, 1.04) },
    uAccent: { value: new THREE.Color(0.31, 0.78, 1.0) },
    uAccentMix: { value: 0.06 },

    uGrain: { value: 0.045 },
    uShakeUv: { value: new THREE.Vector2(0, 0) },
  },

  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,

  fragmentShader: /* glsl */ `
    precision highp float;

    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform vec2  uResolution;
    uniform float uAberration;
    uniform float uVignette;
    uniform float uDamage;
    uniform float uFlash;
    uniform float uDesat;
    uniform float uScanline;
    uniform vec3  uLift;
    uniform vec3  uGain;
    uniform vec3  uAccent;
    uniform float uAccentMix;
    uniform float uGrain;
    uniform vec2  uShakeUv;

    varying vec2 vUv;

    float hash12(vec2 p) {
      vec3 p3 = fract(vec3(p.xyx) * 0.1031);
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z);
    }

    void main() {
      vec2 uv = vUv + uShakeUv;
      vec2 c = uv - 0.5;
      float r2 = dot(c, c);

      // --- Chromatic aberration: radial, zero at center, strong at the edges.
      //     uAberration is driven by trauma / damage / boss phase.
      float ab = uAberration * (0.0016 + r2 * 0.010);
      vec3 col;
      col.r = texture2D(tDiffuse, uv + c * ab).r;
      col.g = texture2D(tDiffuse, uv).g;
      col.b = texture2D(tDiffuse, uv - c * ab).b;

      // --- Theme grade: lift / gain, then a touch of accent in the mids.
      col = col * uGain + uLift;
      float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(col, uAccent * (lum + 0.12), uAccentMix);

      // --- Desaturate (used on death / game over).
      col = mix(vec3(lum), col, 1.0 - uDesat);

      // --- Vignette. Kept gentle: the HUD supplies the *red* danger wash, and
      // two stacked vignettes read as mud.
      float vig = smoothstep(1.15, 0.10, r2 * 2.0);
      col *= mix(1.0, vig, uVignette);

      // --- Damage: red wash pushed in from the edges.
      if (uDamage > 0.001) {
        float edge = smoothstep(0.05, 0.42, r2);
        col = mix(col, vec3(0.85, 0.06, 0.05), edge * uDamage * 0.75);
        col.r += uDamage * 0.05;
      }

      // --- White-out flash.
      col += uFlash;

      // --- Scanlines (very subtle; a 1980s-panel cue, not a CRT pastiche).
      if (uScanline > 0.0) {
        float sl = sin(uv.y * uResolution.y * 1.6) * 0.5 + 0.5;
        col *= 1.0 - uScanline * sl;
      }

      // --- Film grain, animated.
      if (uGrain > 0.0) {
        float g = hash12(uv * uResolution + uTime * 60.0) - 0.5;
        col += g * uGrain;
      }

      gl_FragColor = vec4(col, 1.0);
    }
  `,
};

// ---------------------------------------------------------------------------
// Stack
// ---------------------------------------------------------------------------

export interface PostFxOptions {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.Camera;
  width: number;
  height: number;
  theme?: ThemeName;
  bloomStrength?: number;
}

export class PostFX {
  readonly composer: EffectComposer;
  readonly bloom: UnrealBloomPass;
  readonly grade: ShaderPass;
  private renderPass: RenderPass;
  private outputPass: OutputPass;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.Camera;
  private enabled = true;

  // Smoothed state driven by the game.
  private aberrationTarget = 0;
  private damage = 0;
  private flashV = 0;
  private desat = 0;

  constructor(o: PostFxOptions) {
    this.renderer = o.renderer;
    this.scene = o.scene;
    this.camera = o.camera;

    this.composer = new EffectComposer(o.renderer);
    this.composer.setSize(o.width, o.height);

    this.renderPass = new RenderPass(o.scene, o.camera);
    this.composer.addPass(this.renderPass);

    this.bloom = new UnrealBloomPass(
      new THREE.Vector2(o.width, o.height),
      o.bloomStrength ?? 0.58,
      0.42, // radius
      0.85, // threshold — only genuinely hot pixels bloom. Lower values make
            // every bullet, glow and nebula highlight bleed together into a
            // white sheet, which is exactly what a busy shmup frame is made of.
    );
    this.composer.addPass(this.bloom);

    this.grade = new ShaderPass(GradeShader);
    this.grade.uniforms.uResolution.value.set(o.width, o.height);
    this.composer.addPass(this.grade);

    this.outputPass = new OutputPass();
    this.composer.addPass(this.outputPass);

    this.setTheme(o.theme ?? 'blue_void');
  }

  setTheme(theme: ThemeName): void {
    const t = getTheme(theme);
    const u = this.grade.uniforms;
    u.uAccent.value.setRGB(t.accent[0] / 255, t.accent[1] / 255, t.accent[2] / 255);
    // Each theme gets a complementary lift so the void reads as a color,
    // not as pure black. Derived from the theme's mid nebula tone.
    const neb = t.nebula[1];
    u.uLift.value.setRGB(
      (neb[0] / 255) * 0.035,
      (neb[1] / 255) * 0.030,
      (neb[2] / 255) * 0.060,
    );
  }

  setSize(w: number, h: number): void {
    this.composer.setSize(w, h);
    this.bloom.setSize(w, h);
    this.grade.uniforms.uResolution.value.set(w, h);
  }

  setEnabled(v: boolean): void {
    this.enabled = v;
  }

  get isEnabled(): boolean {
    return this.enabled;
  }

  /** Target aberration 0..1 (trauma, damage, boss phase). */
  setAberration(v: number): void {
    this.aberrationTarget = v;
  }

  /** Target red edge wash 0..1. */
  setDamage(v: number): void {
    this.damage = v;
  }

  /** One-shot white flash. */
  flash(v = 1): void {
    this.flashV = Math.max(this.flashV, v);
  }

  /** Target desaturation 0..1 (death / game over). */
  setDesat(v: number): void {
    this.desat = v;
  }

  setBloom(strength: number): void {
    this.bloom.strength = strength;
  }

  setScanline(v: number): void {
    this.grade.uniforms.uScanline.value = v;
  }

  setGrain(v: number): void {
    this.grade.uniforms.uGrain.value = v;
  }

  setCamera(camera: THREE.Camera): void {
    this.camera = camera;
    this.renderPass.camera = camera;
  }

  update(dt: number, t: number): void {
    const u = this.grade.uniforms;
    // Aberration rises fast and falls slowly — it should linger for a beat
    // after the hit that caused it.
    this.aberrationTarget = Math.max(0, this.aberrationTarget - dt * 1.6);
    u.uAberration.value += (this.aberrationTarget - u.uAberration.value) * Math.min(1, dt * 14);
    u.uDamage.value += (this.damage - u.uDamage.value) * Math.min(1, dt * 9);
    u.uDesat.value += (this.desat - u.uDesat.value) * Math.min(1, dt * 5);
    this.flashV = Math.max(0, this.flashV - dt * 3.2);
    u.uFlash.value = this.flashV;
    u.uTime.value = t;
  }

  render(dt: number): void {
    if (this.enabled) {
      this.composer.render(dt);
    } else {
      // Bypass path for low-end GPUs: straight to the back buffer.
      this.renderer.setRenderTarget(null);
      this.renderer.render(this.scene, this.camera);
    }
  }

  dispose(): void {
    this.composer.dispose();
    this.bloom.dispose();
  }
}
