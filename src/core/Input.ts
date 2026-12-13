/**
 * VOID HUNTER 3D — input.
 *
 * Three input modes share one state object so the simulation never needs to
 * know where a command came from:
 *   - mouse: the ship springs toward the cursor (the default, and the way the
 *     original game was played)
 *   - keyboard: WASD / arrows for direct 8-way movement
 *   - touch: drag anywhere on the playfield
 *
 * Dash vs. propulsion is the subtle part, carried over from BLOQUE 58.8:
 * tapping Shift fires a one-shot DASH, holding it past a 0.28s threshold
 * engages continuous PROPULSION. Both share one heat bar.
 */
import * as THREE from 'three';
import { PLAYER_CLICK_VS_HOLD_THRESHOLD_S } from './settings';

export interface PointerState {
  /** Normalized device coords in the canvas, -1..1. */
  ndcX: number;
  ndcY: number;
  active: boolean;
  /** True while a touch/click is down. */
  down: boolean;
}

/** Ray-direction scratch. See the aliasing note in `pointerToWorld`. */
const _dir = new THREE.Vector3();

export class Input {
  readonly keys = new Set<string>();
  readonly pointer: PointerState = { ndcX: 0, ndcY: -0.8, active: false, down: false };

  /** Edge-triggered flags, cleared by `endFrame()`. */
  private pressed = new Set<string>();

  // Shift handling
  private shiftDownAt = -1;
  shiftConsumedAsDash = false;
  isBoosting = false;

  // Continuous actions
  firing = false;
  laserHeld = false;

  private canvas: HTMLCanvasElement | null = null;
  private el: HTMLElement | null = null;
  private detach: (() => void)[] = [];
  /** Set while the game owns input (title screen, etc.). */
  enabled = true;

  private _navigatorX = 0;
  private _navigatorY = -10;

  attach(canvas: HTMLCanvasElement, el: HTMLElement = canvas): void {
    this.canvas = canvas;
    this.el = el;

    const onKeyDown = (e: KeyboardEvent) => {
      const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      if (!this.keys.has(k)) this.pressed.add(k);
      this.keys.add(k);

      if (k === 'Shift') {
        // `-1` is the "not pressed" sentinel (onKeyUp and onBlur reset it), so
        // the guard has to be `< 0`: `!(-1)` is false, the timestamp was never
        // recorded, and the dash silently never fired.
        if (this.shiftDownAt < 0) this.shiftDownAt = performance.now() / 1000;
      }
      // Prevent the page from scrolling under the canvas.
      if (
        [' ', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Shift', 'Tab'].includes(e.key)
      ) {
        e.preventDefault();
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      this.keys.delete(k);
      if (k === 'Shift') {
        this.shiftDownAt = -1;
        this.shiftConsumedAsDash = true;
        this.isBoosting = false;
      }
    };

    const onBlur = () => {
      this.keys.clear();
      this.pointer.down = false;
      // Losing focus ends pointer control too: `pointerleave` does not always
      // fire when the window is unfocused, and a stale NDC would keep the ship
      // chasing a cursor that is not there.
      this.pointer.active = false;
      this.firing = false;
      this.laserHeld = false;
      this.shiftDownAt = -1;
      this.isBoosting = false;
    };

    const updatePointer = (e: PointerEvent) => {
      const r = this.el!.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) return;
      // The listener is on `window`, so moving into the letterbox would push
      // the NDC outside [-1, 1] and the aim would point off the playfield.
      // Clamping keeps the pointer on the edge of the canvas.
      this.pointer.ndcX = Math.max(-1, Math.min(1, ((e.clientX - r.left) / r.width) * 2 - 1));
      this.pointer.ndcY = Math.max(-1, Math.min(1, -(((e.clientY - r.top) / r.height) * 2 - 1)));
      this.pointer.active = true;
    };

    const onPointerDown = (e: PointerEvent) => {
      updatePointer(e);
      this.pointer.down = true;
      // Right button = secondary fire; left = primary.
      if (e.button === 2) this.laserHeld = true;
      else this.firing = true;
    };
    const onPointerMove = (e: PointerEvent) => updatePointer(e);
    const onPointerUp = (e: PointerEvent) => {
      this.pointer.down = false;
      if (e.button === 2) this.laserHeld = false;
      else this.firing = false;
    };
    const onContext = (e: Event) => e.preventDefault();
    const onPointerLeave = () => {
      // Leaving the window ends pointer control: the ship stops chasing a cursor
      // that is not there, and the crosshair disappears with it.
      this.pointer.active = false;
    };

    window.addEventListener('keydown', onKeyDown, { passive: false });
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    el.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
    el.addEventListener('contextmenu', onContext);
    document.addEventListener('pointerleave', onPointerLeave);

    this.detach.push(
      () => window.removeEventListener('keydown', onKeyDown),
      () => window.removeEventListener('keyup', onKeyUp),
      () => window.removeEventListener('blur', onBlur),
      () => el.removeEventListener('pointerdown', onPointerDown),
      () => window.removeEventListener('pointermove', onPointerMove),
      () => window.removeEventListener('pointerup', onPointerUp),
      () => window.removeEventListener('pointercancel', onPointerUp),
      () => el.removeEventListener('contextmenu', onContext),
      () => document.removeEventListener('pointerleave', onPointerLeave),
    );
  }

  /** True once per physical press. */
  wasPressed(key: string): boolean {
    return this.pressed.has(key);
  }

  down(key: string): boolean {
    return this.keys.has(key);
  }

  anyDown(...keys: string[]): boolean {
    return keys.some((k) => this.keys.has(k));
  }

  /**
   * Resolve Shift into dash / propulsion.
   * @returns true exactly once per tap, on the frame it qualifies as a dash.
   */
  consumeDash(): boolean {
    if (this.shiftDownAt < 0) return false;
    const held = performance.now() / 1000 - this.shiftDownAt;
    if (held >= PLAYER_CLICK_VS_HOLD_THRESHOLD_S) {
      this.shiftConsumedAsDash = true;
      this.isBoosting = true;
      return false;
    }
    if (!this.shiftConsumedAsDash && held > 0.02) {
      this.shiftConsumedAsDash = true;
      return true;
    }
    return false;
  }

  /** Keyboard movement axis, -1..1. */
  axis(): { x: number; y: number } {
    let x = 0;
    let y = 0;
    if (this.anyDown('a', 'ArrowLeft')) x -= 1;
    if (this.anyDown('d', 'ArrowRight')) x += 1;
    if (this.anyDown('w', 'ArrowUp')) y += 1;
    if (this.anyDown('s', 'ArrowDown')) y -= 1;
    const l = Math.hypot(x, y);
    if (l > 1) {
      x /= l;
      y /= l;
    }
    return { x, y };
  }

  get keyboardActive(): boolean {
    return this.axis().x !== 0 || this.axis().y !== 0;
  }

  /**
   * Project the pointer into the play plane at z = 0, using the active camera.
   * `out` receives world coordinates.
   */
  pointerToWorld(camera: THREE.Camera, out: THREE.Vector3): THREE.Vector3 {
    if (!this.canvas) return out.set(this._navigatorX, this._navigatorY, 0);
    out.set(this.pointer.ndcX, this.pointer.ndcY, 0.5);
    out.unproject(camera);
    // Ray from the camera through the pointer, intersected with z = 0.
    //
    // The direction MUST live in its own vector. `out.sub(...)` returns `out`,
    // so binding that to `dir` aliases the two, and the `out.copy(...)` on the
    // next line then overwrites the direction with the camera position: the
    // result silently becomes `camera.position * (1 + dist)`, a few hundred
    // units off the playfield. Every mouse-driven path (ship movement, aim,
    // and now the shots) inherited that, which pinned the ship to the bottom
    // edge and made the mouse look dead.
    const dir = _dir.subVectors(out, camera.position).normalize();
    const dist = -camera.position.z / (dir.z || 1e-6);
    out.copy(camera.position).addScaledVector(dir, dist);
    this._navigatorX = out.x;
    this._navigatorY = out.y;
    return out;
  }

  /** Movement target in world space, or null when using the keyboard. */
  movementTarget(camera: THREE.Camera, out: THREE.Vector3): THREE.Vector3 | null {
    const ax = this.axis();
    if (ax.x !== 0 || ax.y !== 0) return null;
    if (!this.pointer.active) return null;
    this.pointerToWorld(camera, out);
    return out;
  }

  endFrame(): void {
    this.pressed.clear();
  }

  release(): void {
    for (const fn of this.detach) fn();
    this.detach = [];
    this.keys.clear();
  }

  dispose(): void {
    this.release();
  }
}
