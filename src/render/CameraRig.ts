/**
 * VOID HUNTER 3D — camera rig.
 *
 * Uses Eiserloh's trauma² shake model, carried over from the pygame build
 * (`src/systems/screen_shake.py`): gameplay adds *trauma*, trauma decays
 * exponentially, and the actual shake offset is `trauma²`. Squaring matters —
 * it makes small hits subtle and big ones violent, which linear trauma cannot.
 *
 * On top of that this rig adds:
 *   - damped follow with velocity lookahead
 *   - banking roll that leans into lateral movement
 *   - FOV kick on dash / bomb / boss phase
 *   - a dolly that pushes in during boss fights
 */
import * as THREE from 'three';
import { TRAUMA, PLAY_HALF_H, CAMERA_DISTANCE, CAMERA_FOV } from '../core/settings';

export interface CameraTargets {
  /** Player position to follow. */
  x: number;
  y: number;
  /** Player velocity, for lookahead + bank. */
  vx: number;
  vy: number;
  /** True while dashing/propulsing. */
  boosting: boolean;
  /**
   * Y of an active boss, or undefined. When set, the camera stops chasing the
   * player and frames the MIDPOINT instead — otherwise the boss sits above the
   * viewport and the fight is unwinnable and unwatchable.
   */
  focusY?: number;
}

export class CameraRig {
  readonly camera: THREE.PerspectiveCamera;

  private trauma = 0;
  private shakeSeed = Math.random() * 1000;
  private time = 0;

  // Damped follow state.
  private camX = 0;
  private camY = 0;
  private camVX = 0;
  private camVY = 0;
  private roll = 0;
  private fov = CAMERA_FOV;
  /** Transient additive FOV kick from events; decays on its own. */
  private fovKick = 0;
  private dolly = 0;
  private dollyTarget = 0;
  /** 0 = normal framing, 1 = boss framing. Eased, never snapped. */
  private bossBlend = 0;

  private baseDistance = CAMERA_DISTANCE;
  private followStiffness = 9;
  private baseFov = CAMERA_FOV;

  constructor(aspect: number) {
    this.camera = new THREE.PerspectiveCamera(this.fov, aspect, 0.5, 260);
    this.applyTransform(0);
  }

  setAspect(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  /** Add trauma. Values above 1 are clamped by the shake formula itself. */
  addTrauma(v: number): void {
    this.trauma = Math.min(1, this.trauma + v);
  }

  get traumaLevel(): number {
    return this.trauma;
  }

  /** Bump the FOV for a moment (dash, bomb, boss phase). */
  kickFov(amount: number): void {
    this.fovKick = Math.max(this.fovKick, amount);
  }

  /** Push the camera toward the action (boss fight, death). */
  setDolly(v: number): void {
    this.dollyTarget = v;
  }

  /** Snap instantly to the target — used on scene entry. */
  snapTo(t: CameraTargets): void {
    this.camX = t.x;
    this.camY = t.y;
    this.camVX = 0;
    this.camVY = 0;
    this.roll = 0;
    this.bossBlend = t.focusY !== undefined && t.focusY > 0 ? 1 : 0;
    this.applyTransform(0);
  }

  update(dt: number, t: CameraTargets): void {
    this.time += dt;

    // ---- Trauma decay. The pygame original is `trauma *= 0.88^(dt*60)`,
    // which is frame-rate independent; reproduce that exactly.
    this.trauma *= Math.pow(TRAUMA.decay, dt * 60);
    if (this.trauma < 0.0005) this.trauma = 0;
    const shake = this.trauma * this.trauma;

    // ---- Damped follow with lookahead.
    // Normal play: bias the frame downward so the player sits below centre
    // and has room to see incoming enemies — the classic shmup framing.
    // Boss fight: frame the midpoint so BOTH the ship and the boss stay in
    // shot, and ease the framing in rather than snapping.
    const bossFraming =
      t.focusY !== undefined && t.focusY > 0
        ? Math.min(1, this.bossBlend + dt * 2.5)
        : Math.max(0, this.bossBlend - dt * 2.5);
    this.bossBlend = bossFraming;

    // Follow ratio -0.30 (was -0.20) lets the ship reach very near the bottom
    // edge of the canvas when the world clamp is extended a couple of units
    // past the playfield. The camera "leads" the ship's downward motion: at
    // the clamp the ship ends up at ~94% of the canvas height, very close to
    // the HUD. At the top of the playfield the ship ends up at ~7% of the
    // canvas — visible with good clearance from the edge.
    //
    // The previous -0.40 pass caused the aim check to fail on the up-left
    // sweep: the camera leads the ship's ascent by a full r=0.4 step, which
    // moved the cursor's world position faster than the ship's aim could catch
    // up (τ=0.08 s smoothing). 0.30 keeps the bottom-end at 94% (still
    // essentially touching the HUD) and stays within the 20° aim tolerance.
    const followY = t.y * -0.3 - 1.6;
    // Even weighting between ship and boss. The boss is what the player looks
    // at, but the player is the thing they steer — if the look point drifts up,
    // a ship hugging the bottom edge gets clipped by the viewport, which is the
    // one place it can never afford to be clipped.
    const midY = t.y * 0.5 + (t.focusY ?? 0) * 0.5;
    const lookY = followY * (1 - bossFraming) + midY * bossFraming;

    const lookX = t.x * 0.82 + THREE.MathUtils.clamp(t.vx * 0.11, -2.2, 2.2);

    const k = this.followStiffness;
    const ax = (lookX - this.camX) * k * k - this.camVX * 2 * k;
    const ay = (lookY - this.camY) * k * k - this.camVY * 2 * k;
    this.camVX += ax * dt;
    this.camVY += ay * dt;
    this.camX += this.camVX * dt;
    this.camY += this.camVY * dt;

    // ---- Bank into lateral movement.
    const targetRoll = THREE.MathUtils.clamp(-t.vx * 0.5, -7, 7);
    this.roll += (targetRoll - this.roll) * Math.min(1, dt * 6);

    // ---- FOV: transient kick decays on its own; boosting holds it wide.
    this.fovKick = Math.max(0, this.fovKick - dt * 7);
    const targetFov = this.baseFov + this.fovKick + (t.boosting ? 4 : 0);
    this.fov += (targetFov - this.fov) * Math.min(1, dt * 8);

    // ---- Dolly.
    this.dolly += (this.dollyTarget - this.dolly) * Math.min(1, dt * 3);

    this.applyTransform(shake);
  }

  private applyTransform(shake: number): void {
    const s = this.time * 22 + this.shakeSeed;
    // Three decorrelated sine channels: cheaper and smoother than random()
    // per frame, and it never produces a zero-length frame.
    const nx = Math.sin(s * 1.13) * Math.sin(s * 0.41);
    const ny = Math.sin(s * 1.71 + 2.1) * Math.sin(s * 0.63);
    const nr = Math.sin(s * 0.97 + 4.2);

    const mag = shake * TRAUMA.maxOffset;
    const x = this.camX + nx * mag;
    const y = THREE.MathUtils.clamp(this.camY + ny * mag, -PLAY_HALF_H, PLAY_HALF_H);

    this.camera.position.set(x, y, this.baseDistance + this.dolly);
    this.camera.rotation.z = THREE.MathUtils.degToRad(
      this.roll + nr * shake * TRAUMA.maxRoll,
    );
    // A slight downward look keeps the vertical field consistent.
    this.camera.lookAt(x * 0.5, y * 0.92, 0);

    if (this.camera.fov !== this.fov) {
      this.camera.fov = this.fov;
      this.camera.updateProjectionMatrix();
    }
  }

  /** Project a world point to normalized screen coords (0..1), for the HUD. */
  worldToScreen(v: THREE.Vector3, out: { x: number; y: number }): void {
    const p = v.clone().project(this.camera);
    out.x = (p.x + 1) * 0.5;
    out.y = (1 - p.y) * 0.5;
  }
}
