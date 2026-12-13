/**
 * VOID HUNTER 3D — entity view.
 *
 * The render adapter for any hull. Wraps a `Hull` (body + glow geometry) into
 * a scene graph node with:
 *   - a cel-shaded body mesh
 *   - an inverted-hull outline child
 *   - an additive glow mesh (feeds the bloom pass)
 *   - per-entity uniforms for hit flash, emissive pulse, engine throb, wing
 *     flap, dash squash & stretch and death dissolve
 *
 * Geometry is shared and cached per hull type; only the materials are
 * per-entity, which is cheap because three.js caches the compiled program.
 */
import * as THREE from 'three';
import {
  makeToonMaterial,
  trackToonMaterial,
  type ToonMaterial,
} from './materials/ToonMaterial';
import { addOutline, type OutlineMaterial } from './materials/OutlineMaterial';
import type { Hull } from './geometry/Hulls';
import { getTheme, type RGB, type ThemeName } from '../core/palette';
import { toColor } from './geometry/Build';

export interface EntityViewOptions {
  hull: Hull;
  /** Uniform scale applied on top of the hull's own size. */
  scale?: number;
  accent?: RGB;
  theme?: ThemeName;
  /** Enable procedural panel-line detail (player + bosses). */
  panelLines?: boolean;
  panelScale?: number;
  /**
   * Procedural detail relief on the shading normal. Enable on the hulls that
   * are big enough on screen for it to read — on a 30px enemy it is invisible,
   * on a boss it is the difference between a plastic toy and sheet metal.
   */
  bump?: number;
  bumpScale?: number;
  bands?: number;
  rimStrength?: number;
  rimPower?: number;
  specStrength?: number;
  grain?: number;
  /** Wing-flap amplitude; 0 disables the flap branch entirely. */
  flapAmp?: number;
  flapAxis?: 0 | 1;
  outline?: {
    color?: THREE.ColorRepresentation;
    thickness?: number;
    opacity?: number;
  };
  /** Extra emissive on the body (boss cores, charged states). */
  emissive?: number;
  shadowTint?: RGB;
  lightTint?: RGB;
}

const _v = new THREE.Vector3();

export class EntityView {
  readonly root = new THREE.Group();
  readonly body: THREE.Mesh;
  readonly glow: THREE.Mesh | null;
  readonly outlineMaterial: OutlineMaterial;
  readonly material: ToonMaterial;
  readonly glowMaterial: ToonMaterial | null;

  /** World-space engine nozzle anchors, in this entity's local space. */
  readonly engines: { x: number; y: number; z: number }[];

  private baseScale: number;
  private flashT = 0;
  private flashDur = 0;
  private dissolveT = 0;
  private dying = false;
  private pulsePhase = Math.random() * 10;
  private flapPhase = Math.random() * Math.PI * 2;
  private emissiveBase: number;
  private squash = 0;

  constructor(opts: EntityViewOptions) {
    const theme = opts.theme ?? 'blue_void';
    this.baseScale = opts.scale ?? 1;
    this.emissiveBase = opts.emissive ?? 0;

    this.material = trackToonMaterial(
      makeToonMaterial(
        {
          accent: opts.accent,
          bands: opts.bands ?? 3,
          rimStrength: opts.rimStrength ?? 0.85,
          rimPower: opts.rimPower ?? 2.6,
          specStrength: opts.specStrength ?? 0.55,
          panelLines: opts.panelLines ?? false,
          panelScale: opts.panelScale ?? 6,
          bump: opts.bump ?? 0,
          bumpScale: opts.bumpScale ?? 7,
          grain: opts.grain ?? 0.12,
          shadow: opts.shadowTint,
          light: opts.lightTint,
          flapAmp: opts.flapAmp ?? 0,
          flapAxis: opts.flapAxis ?? 0,
        },
        theme,
      ),
    );
    this.material.uniforms.uEmissive.value = this.emissiveBase;

    this.body = new THREE.Mesh(opts.hull.body, this.material);
    this.body.scale.setScalar(this.baseScale);
    this.root.add(this.body);

    addOutline(this.body, {
      color: opts.outline?.color,
      thickness: opts.outline?.thickness,
      opacity: opts.outline?.opacity,
    });
    this.outlineMaterial = (this.body as unknown as { outlineMaterial: OutlineMaterial })
      .outlineMaterial;

    if (opts.hull.glow.getAttribute('position')?.count) {
      const gm = trackToonMaterial(
        makeToonMaterial(
          {
            accent: opts.accent,
            bands: 1,
            rimStrength: 0,
            specStrength: 0,
            grain: 0,
            additive: true,
            ambient: 0.6,
          },
          theme,
        ),
      );
      // Additive glow: keep the peak near 1.2 for a white core. Push it much
      // higher and the emissive parts stop reading as "glowing trim" and become
      // flat white blobs once bloom spreads them.
      gm.uniforms.uEmissive.value = 0.6;
      this.glowMaterial = gm;
      this.glow = new THREE.Mesh(opts.hull.glow, gm);
      this.glow.scale.setScalar(this.baseScale);
      this.glow.renderOrder = 12;
      this.root.add(this.glow);
    } else {
      this.glow = null;
      this.glowMaterial = null;
    }

    this.engines = opts.hull.engines;
    this.root.name = 'entity';
  }

  /** World position of an engine nozzle, accounting for the root transform. */
  engineWorld(i: number, out: THREE.Vector3): THREE.Vector3 {
    const e = this.engines[i % Math.max(1, this.engines.length)];
    if (!e) {
      out.setFromMatrixPosition(this.root.matrixWorld);
      return out;
    }
    _v.set(e.x, e.y, e.z).multiplyScalar(this.baseScale);
    out.copy(_v).applyMatrix4(this.root.matrixWorld);
    return out;
  }

  setPosition(x: number, y: number, z: number): void {
    this.root.position.set(x, y, z);
  }

  setRotationZ(rad: number): void {
    this.body.rotation.z = rad;
    if (this.glow) this.glow.rotation.z = rad;
  }

  setRotationX(rad: number): void {
    this.body.rotation.x = rad;
    if (this.glow) this.glow.rotation.x = rad;
  }

  setRotationY(rad: number): void {
    this.body.rotation.y = rad;
    if (this.glow) this.glow.rotation.y = rad;
  }

  setScale(s: number): void {
    this.baseScale = s;
    this.body.scale.setScalar(s);
    this.glow?.scale.setScalar(s);
  }

  get scale(): number {
    return this.baseScale;
  }

  /** Short white flash on hit. */
  flash(duration = 0.12, color: THREE.ColorRepresentation = 0xffffff): void {
    this.flashT = duration;
    this.flashDur = duration;
    this.material.uniforms.uFlashColor.value.set(color);
  }

  /** Set the steady emissive level (0..~2). */
  setEmissive(v: number): void {
    this.material.uniforms.uEmissive.value = v;
    if (this.glowMaterial) {
      this.glowMaterial.uniforms.uEmissive.value = 0.45 + v * 0.25;
    }
  }

  /** Engine throb: 0..1, modulates the body emissive and outline pulse. */
  setPulse(v: number): void {
    this.material.uniforms.uPulse.value = v;
  }

  /**
   * Detail-relief strength, 0..~0.5, tunable at runtime. A look parameter is
   * much easier to judge with the game running than by rebuilding, and this is
   * also what the A/B capture harness drives.
   */
  setBump(v: number): void {
    this.material.uniforms.uBump.value = v;
  }

  setFlap(amp: number): void {
    this.material.uniforms.uFlapAmp.value = amp;
  }

  setFlapPhase(p: number): void {
    this.flapPhase = p;
  }

  /** Dash squash & stretch: >0 stretches along Y, <0 squashes. */
  setSquash(v: number): void {
    this.squash = v;
  }

  setOpacity(v: number): void {
    const a = Math.max(0, Math.min(1, v));
    this.material.uniforms.uOpacity.value = a;
    if (this.glowMaterial) this.glowMaterial.uniforms.uOpacity.value = a;
    const transparent = a < 0.999;
    this.material.transparent = transparent;
    if (this.glowMaterial) this.glowMaterial.transparent = true;
    this.outlineMaterial.uniforms.uOpacity.value = a;
    this.body.visible = a > 0.01;
    if (this.glow) this.glow.visible = a > 0.01;
  }

  /** Begin the burn-away death animation. `duration` in seconds. */
  startDissolve(duration = 0.6): void {
    this.dying = true;
    this.dissolveT = 0;
    this.material.uniforms.uDissolve.value = 0;
    this.deathDuration = duration;
  }

  private deathDuration = 0.6;

  get isDying(): boolean {
    return this.dying;
  }

  update(dt: number, t: number): void {
    // Hit flash decays fast and flares the outline with it.
    if (this.flashT > 0) {
      this.flashT = Math.max(0, this.flashT - dt);
      const k = this.flashDur > 0 ? this.flashT / this.flashDur : 0;
      this.material.uniforms.uFlash.value = k * k;
      this.outlineMaterial.uniforms.uFlash.value = k * 0.8;
    } else if (this.material.uniforms.uFlash.value !== 0) {
      this.material.uniforms.uFlash.value = 0;
      this.outlineMaterial.uniforms.uFlash.value = 0;
    }

    // Wing flap.
    if (this.material.uniforms.uFlapAmp.value > 0) {
      this.flapPhase += dt * 6;
      this.material.uniforms.uFlap.value = this.flapPhase;
    }

    // Dash squash smoothing.
    this.material.uniforms.uSquash.value += (this.squash - this.material.uniforms.uSquash.value) * Math.min(1, dt * 16);

    // Gentle engine throb so nothing ever looks frozen.
    this.pulsePhase += dt;
    this.outlineMaterial.uniforms.uPulse.value =
      this.material.uniforms.uPulse.value * 0.12 * Math.sin(this.pulsePhase * 6) * 0.5;

    if (this.dying) {
      this.dissolveT += dt / Math.max(0.0001, this.deathDuration);
      this.material.uniforms.uDissolve.value = Math.min(1, this.dissolveT);
      if (this.glowMaterial) {
        this.glowMaterial.uniforms.uEmissive.value = 0.6 + this.dissolveT * 1.6;
      }
      if (this.dissolveT >= 1) this.root.visible = false;
    }

    this.material.uniforms.uTime.value = t;
    if (this.glowMaterial) this.glowMaterial.uniforms.uTime.value = t;
  }

  setVisible(v: boolean): void {
    this.root.visible = v;
  }

  get visible(): boolean {
    return this.root.visible;
  }

  /** Re-tint when the theme changes mid-run. */
  setTheme(theme: ThemeName, accent?: RGB): void {
    const t = getTheme(theme);
    const a = accent ?? t.accent;
    this.material.uniforms.uRimColor.value.setRGB(a[0] / 255, a[1] / 255, a[2] / 255);
    // uMidTint is a Vector3 (a tint multiplier), not a Color.
    this.material.uniforms.uMidTint.value.set(1, 1, 1);
  }

  setFog(color: THREE.Color, near: number, far: number): void {
    this.material.uniforms.fogColor.value.copy(color);
    this.material.uniforms.fogNear.value = near;
    this.material.uniforms.fogFar.value = far;
    this.outlineMaterial.uniforms.fogColor.value.copy(color);
    this.outlineMaterial.uniforms.fogNear.value = near;
    this.outlineMaterial.uniforms.fogFar.value = far;
  }

  dispose(): void {
    this.material.dispose();
    this.outlineMaterial.dispose();
    this.glowMaterial?.dispose();
    this.root.removeFromParent();
  }
}

export { toColor };
