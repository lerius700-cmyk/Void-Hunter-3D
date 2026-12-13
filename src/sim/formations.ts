/**
 * VOID HUNTER 3D — wave formation choreography.
 *
 * Turns the pure curve math of `./paths` into waves that read as
 * *choreographed* rather than scripted: a shared spine plus per-slot offsets
 * and per-slot progress, so a formation holds its shape while it travels down
 * a playfield it does not fit inside.
 *
 * Port of the pygame project's `src/movement/formation.py` +
 * `hybrid.py`, reshaped around the 7 `FormationPattern` names declared in
 * `./types`. No rendering, no three.js.
 *
 * World convention (from `../core/settings`): +Y is up (screen top, where
 * enemies spawn), -Y is down (direction of play). Enemies enter above
 * `PLAY_HALF_H` and are always eventually pushed off the bottom edge or the
 * sides — no formation may orbit forever without exiting.
 *
 * Allocation policy: every slot object and every scratch vector is created
 * once, in the constructor. `update()` performs no allocation at all, which
 * matters because it runs for up to `WAVE.maxEnemiesOnScreen` slots every
 * frame at 120 FPS.
 *
 * Determinism: no `Math.random()`. Every random-looking quantity is drawn
 * from the injected `Rng` at construction time, so the same seed always
 * produces the same wave.
 */
import { DT_CLAMP, PLAY_HALF_H, PLAY_HALF_W, WAVE } from '../core/settings';
import {
  Path2D,
  angleDelta,
  bezierPath,
  clamp01,
  easeInOutCubic,
  polylinePath,
  vec,
  waypointPath,
  type Vec2,
} from './paths';
import type { Rng } from '../core/rng';
import type { EnemyKind, FormationPattern, WaveSpec } from './types';

// ---------------------------------------------------------------------------
// Tunables
// ---------------------------------------------------------------------------

const TAU = Math.PI * 2;
const DEG_PER_RAD = 180 / Math.PI;

/** How far past the bottom edge a member is carried before it is culled. */
const EXIT_MARGIN = 4;

/** How far above the top edge a formation is born. */
const ENTRY_MARGIN = 6;

/**
 * Hard cap on a formation's lifetime in seconds. Every pattern descends a
 * bounded distance, so capping the duration guarantees the wave ends, and it
 * keeps a formation inside the wave manager's `maxDurationS` window even when
 * the caller asks for the slowest pattern speed.
 */
const MAX_LIFETIME_S = 9;

/** Exponential smoothing rate for slot heading, per second. */
const HEADING_LERP_PER_S = 9;

/**
 * How far past `t = 1` a member keeps travelling (in normalized progress)
 * before freezing. `done` is already true at `t = 1`, but a member that
 * completed its path must not visibly park on the boundary for the frame or
 * two the wave manager takes to cull it.
 */
const OVERSHOOT = 0.4;

/**
 * World units of extra trail per unit of progress lag, applied to the group
 * patterns. This is what lets a formation hold its shape *and* let its tail
 * members visibly fall behind.
 */
const TAIL_STRETCH = 3;

/** Every pattern, in canonical order. Used for wave-chain coverage. */
const PATTERNS: readonly FormationPattern[] = [
  'v_formation',
  'sine_sweep',
  'bezier_sweep',
  'pincer_cross',
  'oscillating_butterfly',
  'lissajous_cloud',
  'dice_grid',
];

/** Per-archetype formation footprint. Big hulls need bigger gaps. */
const SIZE_SCALE: Record<EnemyKind, number> = {
  scout: 1,
  cruiser: 1.2,
  heavy: 1.5,
  kamikaze: 0.85,
  drone: 0.8,
  sniper: 1.1,
  turret: 1.35,
  carrier: 1.9,
  sub_boss: 2.2,
  mine_asteroid: 1.25,
};

/** Per-archetype pace. Heavies lumber, drones and kamikazes dart. */
const PACE_SCALE: Record<EnemyKind, number> = {
  scout: 1.15,
  cruiser: 1,
  heavy: 0.78,
  kamikaze: 1.4,
  drone: 1.25,
  sniper: 0.95,
  turret: 0.85,
  carrier: 0.7,
  sub_boss: 0.6,
  mine_asteroid: 0.7,
};

/** Difficulty ramp for `buildLevelWaves`, earliest first. */
const ARCHETYPE_RAMP: readonly (readonly EnemyKind[])[] = [
  ['scout', 'cruiser', 'drone'],
  ['scout', 'cruiser', 'drone', 'kamikaze'],
  ['cruiser', 'kamikaze', 'drone', 'sniper'],
  ['heavy', 'kamikaze', 'sniper', 'turret'],
  ['heavy', 'turret', 'sniper', 'carrier'],
  ['carrier', 'heavy', 'turret', 'sniper'],
];

// ---------------------------------------------------------------------------
// Public contracts
// ---------------------------------------------------------------------------

/** One enemy inside a formation. Mutated in place every frame. */
export interface FormationSlot {
  /** Position now. */
  pos: Vec2;
  /** Rotation in degrees, already smoothed. */
  heading: number;
  /** 0..1 progress through the formation's own lifecycle. */
  t: number;
  /** True once the slot's path is exhausted and it should be culled. */
  done: boolean;
}

/** A choreographed group of enemies sharing one lifecycle. */
export interface Formation {
  readonly pattern: FormationPattern;
  readonly count: number;
  /** Per-slot absolute progress, each advancing at its own rate. */
  update(dt: number, playerPos: Vec2): void;
  slot(i: number): FormationSlot;
  /** Advance the shared formation phase, e.g. on boss phase change. */
  restart(): void;
  dispose(): void;
}

/**
 * A spawn flying from off-screen into a formation slot.
 *
 * Write `t`, read `pos` / `heading` / `done`. `pos` is a *shared, mutated*
 * object — copy it if you need to keep it past the next frame.
 */
export interface Path2DEntry {
  pos: Vec2;
  heading: number;
  t: number;
  done: boolean;
}

// ---------------------------------------------------------------------------
// Small numeric helpers
// ---------------------------------------------------------------------------

/** Coerce any scalar to a finite number. Nothing may reach the sim as NaN. */
function fin(v: number, fallback = 0): number {
  return Number.isFinite(v) ? v : fallback;
}

/** Frame delta guard: finite, positive, and never longer than one clamped frame. */
function safeDt(dt: number): number {
  if (!Number.isFinite(dt) || dt <= 0) return 0;
  return Math.min(dt, DT_CLAMP);
}

/** Post-completion travel along a path, so members never park on a boundary. */
function overshootSpan(t: number, pathLength: number): number {
  if (t <= 1) return 0;
  return Math.min(t - 1, OVERSHOOT) * pathLength;
}

/**
 * Unit tangent of `path` at `t`, from a forward difference, written into
 * `out`. `a` and `b` are caller-owned scratch vectors. A degenerate path
 * yields straight down, the direction of play, never NaN.
 */
function tangentInto(path: Path2D, t: number, a: Vec2, b: Vec2, out: Vec2): void {
  path.atInto(t, a);
  path.atInto(Math.min(1, t + 1 / 512), b);
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l = Math.hypot(dx, dy);
  if (l > 1e-9) {
    out.x = dx / l;
    out.y = dy / l;
  } else {
    out.x = 0;
    out.y = -1;
  }
}

// ---------------------------------------------------------------------------
// Shared base
// ---------------------------------------------------------------------------

/** Everything a pattern needs to lay itself out, resolved once up front. */
interface FormationCtx {
  readonly rng: Rng;
  readonly count: number;
  readonly spacing: number;
  readonly speed: number;
  readonly entryY: number;
  readonly exitY: number;
  readonly telegraphS: number;
  readonly pace: number;
}

/**
 * Seconds for a pattern to descend from `entryY` to `bottomY` at `factor`
 * speed. `bottomY` is normally the shared `exitY`, but a group pattern pushes
 * it lower by its own circumradius so that the **rearmost** member, not just
 * the leader, ends up past the bottom edge.
 *
 * The result is the requested descent time, capped at {@link MAX_LIFETIME_S}.
 * The cap is what guarantees a wave always ends; below it, the caller's `speed`
 * is honoured exactly.
 */
function descentDuration(ctx: FormationCtx, factor: number, bottomY = ctx.exitY): number {
  const span = Math.max(1, ctx.entryY - bottomY);
  const v = Math.max(0.25, ctx.speed * ctx.pace * factor);
  return Math.min(MAX_LIFETIME_S, span / v);
}

/**
 * Base class holding the per-slot state, the heading smoother and the
 * lifecycle. Subclasses only implement `step` (position one slot, return its
 * target heading); the base owns progress, smoothing and bounds.
 *
 * Pattern maths is split deliberately: **group** patterns (V, sine, grid)
 * evaluate a shared spine at the leader's progress and add fixed per-slot
 * offsets, which is what makes the shape hold; **per-member** patterns
 * (bezier, pincer, cloud) give every slot its own path at its own progress.
 * Both use the same `lag` array to stagger members, so tail slots trail.
 */
abstract class FormationBase implements Formation {
  readonly pattern: FormationPattern;
  readonly count: number;
  /** Telegraph time the wave manager should show before the first spawn. */
  readonly telegraphS: number;

  protected readonly slots: FormationSlot[] = [];
  /** Absolute per-slot progress. May run slightly past 1 during overshoot. */
  protected readonly prog: Float64Array;
  /** Per-slot progress rate, in normalized units per second. */
  protected readonly rate: Float64Array;
  /** Per-slot progress lag; a slot is placed at `prog[i] - lag[i]`. */
  protected readonly lag: Float64Array;
  /** Shared formation phase, advanced by `restart()`. */
  protected phase = 0;

  constructor(pattern: FormationPattern, ctx: FormationCtx) {
    this.pattern = pattern;
    this.count = ctx.count;
    this.telegraphS = ctx.telegraphS;
    this.prog = new Float64Array(ctx.count);
    this.rate = new Float64Array(ctx.count);
    this.lag = new Float64Array(ctx.count);
    for (let i = 0; i < ctx.count; i++) {
      this.slots.push({ pos: { x: 0, y: 0 }, heading: 0, t: 0, done: false });
    }
  }

  /** Called once per frame, after all progress advanced, before any slot steps. */
  protected begin(): void {
    /* patterns with a shared spine precompute it here */
  }

  /**
   * Position slot `i` for this frame and return its *target* heading in
   * degrees. Must also set `s.t` and `s.done`. Must not allocate.
   */
  protected abstract step(i: number, s: FormationSlot): number;

  update(dt: number, _playerPos: Vec2): void {
    const d = safeDt(dt);
    const n = this.count;
    const cap = 1 + OVERSHOOT;
    for (let i = 0; i < n; i++) {
      const p = this.prog[i] + d * this.rate[i];
      this.prog[i] = p > cap ? cap : p;
    }
    this.begin();
    const k = 1 - Math.exp(-HEADING_LERP_PER_S * d);
    for (let i = 0; i < n; i++) {
      const s = this.slots[i];
      const target = this.step(i, s);
      s.heading += angleDelta(s.heading, fin(target, s.heading)) * k;
    }
  }

  slot(i: number): FormationSlot {
    if (!Number.isInteger(i) || i < 0 || i >= this.count) {
      throw new RangeError(`formation slot ${i} out of range (count=${this.count})`);
    }
    return this.slots[i];
  }

  restart(): void {
    this.phase = (this.phase + 1) % 64;
    this.prog.fill(0);
    this.onRestart();
  }

  /** Hook for patterns that cache derived state (e.g. rebuilt paths). */
  protected onRestart(): void {
    /* no cached derived state by default */
  }

  dispose(): void {
    /* nothing to release: every buffer is owned by this instance */
  }
}

// ---------------------------------------------------------------------------
// 1. v_formation — a true arrowhead
// ---------------------------------------------------------------------------

/**
 * Classic Star Fox arrowhead: one leader on the nose, rows stepping back and
 * out behind it, travelling down a straight vertical spine.
 *
 * The shape holds exactly because the row offsets are fixed vectors added to
 * a shared spine position, while the members' progress rates and lags differ.
 * The tail therefore trails *and* the arrowhead keeps its geometry. Row
 * spacing (`0.9 * spacing`) exceeds the largest hull radius, so no two slots
 * can overlap. The spine ends one circumradius lower than the shared exit
 * line, so the last row is off-screen when the lifecycle completes.
 */
class VFormation extends FormationBase {
  private readonly offX: Float64Array;
  private readonly offY: Float64Array;
  private readonly spine: Path2D;
  private readonly span: number;
  private readonly a: Vec2 = { x: 0, y: 0 };
  private readonly b: Vec2 = { x: 0, y: 0 };
  private readonly tan: Vec2 = { x: 0, y: -1 };
  private lead = 0;

  constructor(pattern: FormationPattern, ctx: FormationCtx) {
    super(pattern, ctx);
    const spacing = ctx.spacing;
    const back = spacing * 0.9;
    const arm = spacing * 0.5;
    this.offX = new Float64Array(ctx.count);
    this.offY = new Float64Array(ctx.count);
    let radius = 0;
    for (let i = 1; i < ctx.count; i++) {
      const row = Math.ceil(i / 2);
      this.offX[i] = (i % 2 === 1 ? -arm : arm) * row;
      this.offY[i] = back * row;
      radius = Math.max(radius, Math.hypot(this.offX[i], this.offY[i]));
    }
    this.spine = polylinePath([vec(0, ctx.entryY), vec(0, ctx.exitY - radius)]);
    this.span = this.spine.length;
    const dur = descentDuration(ctx, 1, ctx.exitY - radius);
    for (let i = 0; i < ctx.count; i++) {
      this.rate[i] = (1 / dur) * (i === 0 ? 1 : ctx.rng.range(0.93, 1));
    }
  }

  protected override begin(): void {
    this.lead = clamp01(this.prog[0]);
    tangentInto(this.spine, this.lead, this.a, this.b, this.tan);
  }

  protected override step(i: number, s: FormationSlot): number {
    const raw = this.prog[i];
    const t = clamp01(raw);
    const trail = Math.max(0, this.lead - t) * TAIL_STRETCH;
    s.pos.x = this.a.x + this.offX[i];
    s.pos.y = this.a.y + this.offY[i] + trail - overshootSpan(raw, this.span);
    s.t = t;
    s.done = raw >= 1;
    return Math.atan2(this.tan.y, this.tan.x) * DEG_PER_RAD;
  }
}

// ---------------------------------------------------------------------------
// 2. sine_sweep — a snake across the playfield
// ---------------------------------------------------------------------------

/**
 * The whole flight is one sine across the playfield. Slots are laid out in
 * three rows, and **each row gets its own phase shift**, so the group reads
 * as a snake rather than a rigid block. Row offsets trail behind the leader's
 * progress, keeping the wavefront coherent.
 */
class SineSweep extends FormationBase {
  private readonly amp: number;
  private readonly cycles = 1.5;
  private readonly y0: number;
  private readonly y1: number;
  private readonly offX: Float64Array;
  private readonly offY: Float64Array;
  private readonly rowPhase: Float64Array;
  private readonly span: number;
  private lead = 0;

  constructor(pattern: FormationPattern, ctx: FormationCtx) {
    super(pattern, ctx);
    const rows = 3;
    const cols = Math.max(1, Math.ceil(ctx.count / rows));
    this.amp = PLAY_HALF_W * 0.82;
    this.y0 = ctx.entryY;
    this.offX = new Float64Array(ctx.count);
    this.offY = new Float64Array(ctx.count);
    this.rowPhase = new Float64Array(ctx.count);
    let radius = 0;
    for (let i = 0; i < ctx.count; i++) {
      const row = i % rows;
      const col = Math.floor(i / rows);
      this.offX[i] = (col - (cols - 1) / 2) * ctx.spacing * 0.9;
      this.offY[i] = row * ctx.spacing * 0.8;
      this.rowPhase[i] = (row * TAU) / rows / 2;
      radius = Math.max(radius, Math.hypot(this.offX[i], this.offY[i]));
    }
    this.y1 = ctx.exitY - radius;
    this.span = Math.max(1, ctx.entryY - this.y1);
    const dur = descentDuration(ctx, 1, this.y1);
    for (let i = 0; i < ctx.count; i++) {
      this.rate[i] = (1 / dur) * (i === 0 ? 1 : ctx.rng.range(0.94, 1));
    }
  }

  protected override begin(): void {
    this.lead = clamp01(this.prog[0]);
  }

  protected override step(i: number, s: FormationSlot): number {
    const raw = this.prog[i];
    const t = clamp01(raw);
    const th = this.lead;
    const w = TAU * this.cycles * th + this.rowPhase[i] + this.phase * 0.25;
    const cx = this.amp * Math.sin(w);
    const cy = this.y0 + (this.y1 - this.y0) * th;
    const trail = Math.max(0, this.lead - t) * TAIL_STRETCH;
    s.pos.x = cx + this.offX[i];
    s.pos.y = cy + this.offY[i] + trail - overshootSpan(raw, this.span);
    s.t = t;
    s.done = raw >= 1;
    // Tangent of the spine: dx/dtheta from the sine, dy/dtheta from descent.
    const dx = this.amp * TAU * this.cycles * Math.cos(w);
    const dy = this.y1 - this.y0;
    return Math.atan2(dy, dx) * DEG_PER_RAD;
  }
}

// ---------------------------------------------------------------------------
// 3. bezier_sweep — per-member weaves
// ---------------------------------------------------------------------------

/**
 * Every member rides its **own** cubic bezier with seeded control points. A
 * shared weave term is added to the control points so the group still reads as
 * one choreography, while per-member jitter keeps it from looking stamped out.
 *
 * Two thirds of the members exit through the **sides** and the rest through
 * the bottom, so the wave visibly leaves the playfield instead of parking in
 * it. After its path completes a member keeps travelling along the exit
 * tangent for up to {@link OVERSHOOT} of the path length.
 */
class BezierSweep extends FormationBase {
  private readonly paths: Path2D[] = [];
  private readonly exX: Float64Array;
  private readonly exY: Float64Array;
  private readonly a: Vec2 = { x: 0, y: 0 };
  private readonly b: Vec2 = { x: 0, y: 0 };
  private readonly tan: Vec2 = { x: 0, y: -1 };

  constructor(pattern: FormationPattern, ctx: FormationCtx) {
    super(pattern, ctx);
    const rng = ctx.rng;
    const span = Math.max(1, ctx.entryY - ctx.exitY);
    const weaveAmp = PLAY_HALF_W * 0.55;
    const weavePhase = rng.range(0, TAU);
    this.exX = new Float64Array(ctx.count);
    this.exY = new Float64Array(ctx.count);
    for (let i = 0; i < ctx.count; i++) {
      const lane = (i % 3) - 1;
      const p0 = vec(lane * PLAY_HALF_W * 0.5 + rng.range(-1, 1), ctx.entryY);
      const p1 = vec(
        weaveAmp * Math.sin(weavePhase) + rng.range(-PLAY_HALF_W * 0.6, PLAY_HALF_W * 0.6),
        ctx.entryY - span * (0.28 + rng.range(0, 0.12)),
      );
      const p2 = vec(
        weaveAmp * Math.sin(weavePhase + Math.PI * 0.75) +
          rng.range(-PLAY_HALF_W * 0.6, PLAY_HALF_W * 0.6),
        ctx.entryY - span * (0.66 + rng.range(0, 0.12)),
      );
      const side = i % 2 === 0 ? 1 : -1;
      const viaSide = i % 3 !== 2;
      const p3 = viaSide
        ? vec(side * (PLAY_HALF_W + EXIT_MARGIN), ctx.exitY + span * rng.range(0.35, 0.6))
        : vec(rng.range(-PLAY_HALF_W, PLAY_HALF_W), ctx.exitY);
      const path = bezierPath(p0, p1, p2, p3);
      const exit = path.tangentAt(1);
      this.exX[i] = exit.x;
      this.exY[i] = exit.y;
      this.paths.push(path);
    }
    const dur = descentDuration(ctx, 1);
    for (let i = 0; i < ctx.count; i++) {
      this.rate[i] = (1 / dur) * (i === 0 ? 1 : rng.range(0.9, 1));
    }
  }

  protected override step(i: number, s: FormationSlot): number {
    const path = this.paths[i];
    const raw = this.prog[i];
    const t = clamp01(raw);
    tangentInto(path, t, this.a, this.b, this.tan);
    const over = overshootSpan(raw, path.length);
    s.pos.x = this.a.x + this.exX[i] * over;
    s.pos.y = this.a.y + this.exY[i] * over;
    s.t = t;
    s.done = raw >= 1;
    return Math.atan2(this.tan.y, this.tan.x) * DEG_PER_RAD;
  }
}

// ---------------------------------------------------------------------------
// 4. pincer_cross
// ---------------------------------------------------------------------------

/**
 * Two mirrored columns enter from the top-left and top-right corners, converge
 * dead center, then cross and leave through the **opposite side**.
 *
 * A column is a single path walked by several members at staggered progress,
 * so the members are automatically spaced by `spacing` along the route and
 * can never overlap. The crossing height and the bow through the center are
 * drawn from the seed, so the pincer does not replay identically.
 */
class PincerCross extends FormationBase {
  private readonly paths: Path2D[] = [];
  private readonly exX: Float64Array;
  private readonly exY: Float64Array;
  private readonly a: Vec2 = { x: 0, y: 0 };
  private readonly b: Vec2 = { x: 0, y: 0 };
  private readonly tan: Vec2 = { x: 0, y: -1 };

  constructor(pattern: FormationPattern, ctx: FormationCtx) {
    super(pattern, ctx);
    const rng = ctx.rng;
    const span = Math.max(1, ctx.entryY - ctx.exitY);
    const crossY = ctx.entryY - span * rng.range(0.44, 0.6);
    this.exX = new Float64Array(ctx.count);
    this.exY = new Float64Array(ctx.count);
    for (let i = 0; i < ctx.count; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const route = waypointPath(
        [
          vec(side * (PLAY_HALF_W + 2), ctx.entryY),
          vec(side * PLAY_HALF_W * 0.5, crossY + span * 0.18),
          vec(0, crossY),
          vec(-side * PLAY_HALF_W * 0.5, crossY - span * 0.2),
          vec(-side * (PLAY_HALF_W + EXIT_MARGIN), crossY - span * 0.34),
        ],
        false,
        easeInOutCubic,
      );
      const exit = route.tangentAt(1);
      this.exX[i] = exit.x;
      this.exY[i] = exit.y;
      this.paths.push(route);
    }
    // Column spacing in normalized-path units, so members sit `spacing` apart
    // along the route whatever the route's total length is.
    const colStep = ctx.spacing / Math.max(1, this.paths[0].length);
    const dur = descentDuration(ctx, 1.05);
    for (let i = 0; i < ctx.count; i++) {
      this.rate[i] = 1 / dur;
      this.lag[i] = Math.min(0.6, Math.floor(i / 2) * colStep);
    }
  }

  protected override step(i: number, s: FormationSlot): number {
    const path = this.paths[i];
    const raw = this.prog[i] - this.lag[i];
    const t = clamp01(raw);
    tangentInto(path, t, this.a, this.b, this.tan);
    const over = overshootSpan(raw, path.length);
    s.pos.x = this.a.x + this.exX[i] * over;
    s.pos.y = this.a.y + this.exY[i] * over;
    s.t = t;
    s.done = raw >= 1;
    return Math.atan2(this.tan.y, this.tan.x) * DEG_PER_RAD;
  }
}

// ---------------------------------------------------------------------------
// 5. oscillating_butterfly
// ---------------------------------------------------------------------------

/**
 * A tightly wound Lissajous **3:2** (the same frequency convention as
 * `lissajousPath`) riding a monotonic descent, so the group is wound tight
 * while still guaranteeing it eventually leaves the bottom of the screen.
 *
 * Because the spine is a real `Path2D`, it is arc-length parameterized: the
 * ship holds a constant speed through the tight crossings instead of
 * accelerating through them, which is what makes the weave read as a
 * butterfly rather than a blur. Each member carries a fixed radial offset so
 * the group has volume instead of being a single line.
 */
class ButterflyFormation extends FormationBase {
  private readonly spine: Path2D;
  private readonly offX: Float64Array;
  private readonly offY: Float64Array;
  private readonly a: Vec2 = { x: 0, y: 0 };
  private readonly b: Vec2 = { x: 0, y: 0 };
  private readonly tan: Vec2 = { x: 0, y: -1 };
  private lead = 0;

  constructor(pattern: FormationPattern, ctx: FormationCtx) {
    super(pattern, ctx);
    const rng = ctx.rng;
    const amp = PLAY_HALF_W * 0.52;
    const phase = rng.range(0, TAU);
    const wobble = ctx.spacing * 0.9;
    const top = ctx.entryY;
    this.offX = new Float64Array(ctx.count);
    this.offY = new Float64Array(ctx.count);
    let radius = 0;
    for (let i = 0; i < ctx.count; i++) {
      const r = ctx.spacing * rng.range(0.45, 1.1);
      const a = rng.range(0, TAU);
      this.offX[i] = Math.cos(a) * r;
      this.offY[i] = Math.sin(a) * r * 0.72;
      radius = Math.max(radius, Math.hypot(this.offX[i], this.offY[i]));
    }
    const bottom = ctx.exitY - radius;
    this.spine = new Path2D(
      (t) => {
        const th = TAU * t;
        return {
          x: amp * Math.sin(3 * th + phase),
          y: top + (bottom - top) * t + wobble * Math.sin(2 * th + phase),
        };
      },
      { closed: false },
    );
    const dur = descentDuration(ctx, 0.85, bottom);
    for (let i = 0; i < ctx.count; i++) {
      this.rate[i] = (1 / dur) * (i === 0 ? 1 : rng.range(0.92, 1));
    }
  }

  protected override begin(): void {
    this.lead = clamp01(this.prog[0]);
    tangentInto(this.spine, this.lead, this.a, this.b, this.tan);
  }

  protected override step(i: number, s: FormationSlot): number {
    const raw = this.prog[i];
    const t = clamp01(raw);
    const trail = Math.max(0, this.lead - t) * TAIL_STRETCH;
    s.pos.x = this.a.x + this.offX[i];
    s.pos.y = this.a.y + this.offY[i] + trail - overshootSpan(raw, this.spine.length);
    s.t = t;
    s.done = raw >= 1;
    return Math.atan2(this.tan.y, this.tan.x) * DEG_PER_RAD;
  }
}

// ---------------------------------------------------------------------------
// 6. lissajous_cloud
// ---------------------------------------------------------------------------

/**
 * A loose cloud: every member gets its **own** Lissajous path with its own
 * phase, amplitude and wobble, drifting downward slowly. Because each path
 * descends a bounded distance, even this "slow drift" ends within
 * {@link MAX_LIFETIME_S}.
 */
class LissajousCloud extends FormationBase {
  private readonly paths: Path2D[] = [];
  private readonly exX: Float64Array;
  private readonly exY: Float64Array;
  private readonly a: Vec2 = { x: 0, y: 0 };
  private readonly b: Vec2 = { x: 0, y: 0 };
  private readonly tan: Vec2 = { x: 0, y: -1 };

  constructor(pattern: FormationPattern, ctx: FormationCtx) {
    super(pattern, ctx);
    const rng = ctx.rng;
    this.exX = new Float64Array(ctx.count);
    this.exY = new Float64Array(ctx.count);
    for (let i = 0; i < ctx.count; i++) {
      const amp = PLAY_HALF_W * rng.range(0.55, 0.9);
      const phase = rng.range(0, TAU);
      const wobble = ctx.spacing * rng.range(0.5, 1.1);
      const top = ctx.entryY + rng.range(0, 3);
      const bottom = ctx.exitY - rng.range(0, 2);
      const path = new Path2D(
        (t) => {
          const th = TAU * t;
          return {
            x: amp * Math.sin(3 * th + phase),
            y: top + (bottom - top) * t + wobble * Math.sin(2 * th + phase * 0.7),
          };
        },
        { closed: false },
      );
      const exit = path.tangentAt(1);
      this.exX[i] = exit.x;
      this.exY[i] = exit.y;
      this.paths.push(path);
    }
    const dur = descentDuration(ctx, 0.6);
    for (let i = 0; i < ctx.count; i++) {
      this.rate[i] = (1 / dur) * rng.range(0.82, 1);
    }
  }

  protected override step(i: number, s: FormationSlot): number {
    const path = this.paths[i];
    const raw = this.prog[i];
    const t = clamp01(raw);
    tangentInto(path, t, this.a, this.b, this.tan);
    const over = overshootSpan(raw, path.length);
    s.pos.x = this.a.x + this.exX[i] * over;
    s.pos.y = this.a.y + this.exY[i] * over;
    s.t = t;
    s.done = raw >= 1;
    return Math.atan2(this.tan.y, this.tan.x) * DEG_PER_RAD;
  }
}

// ---------------------------------------------------------------------------
// 7. dice_grid — the pinwheel
// ---------------------------------------------------------------------------

/**
 * A rotating rectangular lattice ("pinwheel"): rows are offset by half a cell
 * like bricks, and the whole grid spins slowly — under one full turn per
 * traversal, so it never loops.
 *
 * Cell pitch is `1.2 * spacing`, comfortably above the largest hull diameter,
 * so no two slots ever overlap. Each slot's heading is its *own* velocity:
 * the centre drift plus the rotational term, which is what sells the
 * pinwheel read.
 */
class DiceGrid extends FormationBase {
  private readonly lx: Float64Array;
  private readonly ly: Float64Array;
  private readonly spin: number;
  private readonly drift: number;
  private readonly driftCycles = 0.5;
  private readonly y0: number;
  private readonly y1: number;
  private lead = 0;

  constructor(pattern: FormationPattern, ctx: FormationCtx) {
    super(pattern, ctx);
    const cols = Math.max(1, Math.min(ctx.count, Math.ceil(Math.sqrt(ctx.count * 1.4))));
    const cell = ctx.spacing * 1.2;
    this.spin = TAU * 0.28;
    this.drift = PLAY_HALF_W * 0.25;
    this.y0 = ctx.entryY;
    this.lx = new Float64Array(ctx.count);
    this.ly = new Float64Array(ctx.count);
    let radius = 0;
    for (let i = 0; i < ctx.count; i++) {
      const r = Math.floor(i / cols);
      const c = i % cols;
      this.lx[i] = (c - (cols - 1) / 2) * cell + (r % 2 === 1 ? cell * 0.5 : 0);
      this.ly[i] = r * cell * 0.9;
      radius = Math.max(radius, Math.hypot(this.lx[i], this.ly[i]));
    }
    // The lattice spins, so its farthest point is a circumradius away: drop
    // the centre by that much and the rearmost corner still exits.
    this.y1 = ctx.exitY - radius;
    const dur = descentDuration(ctx, 1, this.y1);
    for (let i = 0; i < ctx.count; i++) {
      this.rate[i] = (1 / dur) * (i === 0 ? 1 : ctx.rng.range(0.94, 1));
    }
  }

  protected override begin(): void {
    this.lead = clamp01(this.prog[0]);
  }

  protected override step(i: number, s: FormationSlot): number {
    const raw = this.prog[i];
    const t = clamp01(raw);
    const th = this.lead;
    const ang = this.spin * th + this.phase * 0.3;
    const c = Math.cos(ang);
    const sn = Math.sin(ang);
    const ox = this.lx[i];
    const oy = this.ly[i];
    const cx = this.drift * Math.sin(TAU * this.driftCycles * th);
    const cy = this.y0 + (this.y1 - this.y0) * th;
    const trail = Math.max(0, this.lead - t) * TAIL_STRETCH;
    s.pos.x = cx + (ox * c - oy * sn);
    s.pos.y = cy + (ox * sn + oy * c) + trail - overshootSpan(raw, Math.abs(this.y1 - this.y0));
    s.t = t;
    s.done = raw >= 1;
    // Velocity = rotational term + centre drift, per unit of progress.
    const rx = this.spin * (-ox * sn - oy * c);
    const ry = this.spin * (ox * c - oy * sn);
    const vx = rx + this.drift * TAU * this.driftCycles * Math.cos(TAU * this.driftCycles * th);
    const vy = ry + (this.y1 - this.y0);
    return Math.atan2(vy, vx) * DEG_PER_RAD;
  }
}

// ---------------------------------------------------------------------------
// Factory
// ---------------------------------------------------------------------------

/** Options accepted by {@link createFormation}. */
export interface FormationOptions {
  /** Slot pitch in world units. Defaults to a seeded value in the WAVE range. */
  spacing?: number;
  /** Descent speed in world units per second. Defaults to the WAVE range. */
  speed?: number;
  /** Y at which the formation is born. Defaults to just above the top edge. */
  entryY?: number;
  /** Telegraph time the wave manager should show before the first spawn. */
  telegraphS?: number;
}

/**
 * Build one choreographed formation.
 *
 * `archetype` scales the slot spacing and the pace, so a carrier formation
 * spreads out and lumbers where a drone formation darts. Every random-looking
 * quantity is drawn from `rng` here, once, which makes the whole formation a
 * pure function of (pattern, archetype, count, rng seed, opts).
 *
 * @throws if `pattern` is not a known `FormationPattern`. There is no silent
 *   fallback: an unhandled pattern is a programming error, not a default.
 */
export function createFormation(
  pattern: FormationPattern,
  archetype: EnemyKind,
  count: number,
  rng: Rng,
  opts?: FormationOptions,
): Formation {
  const n = Math.max(0, Math.floor(fin(count)));
  const size = SIZE_SCALE[archetype] ?? 1;
  const pace = PACE_SCALE[archetype] ?? 1;
  const ctx: FormationCtx = {
    rng,
    count: n,
    spacing: Math.max(0.25, (opts?.spacing ?? rng.range(WAVE.formationSpacingMin, WAVE.formationSpacingMax)) * size),
    speed: Math.max(0.25, (opts?.speed ?? rng.range(WAVE.patternSpeedMin, WAVE.patternSpeedMax)) * pace),
    entryY: opts?.entryY ?? PLAY_HALF_H + ENTRY_MARGIN,
    exitY: -(PLAY_HALF_H + EXIT_MARGIN),
    telegraphS: Math.max(0, fin(opts?.telegraphS ?? 0)),
    pace,
  };
  switch (pattern) {
    case 'v_formation':
      return new VFormation(pattern, ctx);
    case 'sine_sweep':
      return new SineSweep(pattern, ctx);
    case 'bezier_sweep':
      return new BezierSweep(pattern, ctx);
    case 'pincer_cross':
      return new PincerCross(pattern, ctx);
    case 'oscillating_butterfly':
      return new ButterflyFormation(pattern, ctx);
    case 'lissajous_cloud':
      return new LissajousCloud(pattern, ctx);
    case 'dice_grid':
      return new DiceGrid(pattern, ctx);
    default: {
      const unhandled: never = pattern;
      throw new Error(`createFormation: unhandled formation pattern "${String(unhandled)}"`);
    }
  }
}

// ---------------------------------------------------------------------------
// Level wave chain
// ---------------------------------------------------------------------------

/** Archetype pool for a difficulty fraction `p` in [0, 1]. */
function archetypePool(p: number): readonly EnemyKind[] {
  const i = Math.min(ARCHETYPE_RAMP.length - 1, Math.max(0, Math.floor(p * ARCHETYPE_RAMP.length)));
  return ARCHETYPE_RAMP[i];
}

/**
 * Build a randomized but reproducible level-1 wave chain.
 *
 * - **Ramps difficulty**: scout/cruiser early, heavy/kamikaze/sniper/turret/
 *   carrier late, via {@link ARCHETYPE_RAMP}.
 * - **Ramps counts** from 4 to ~13, clamped to `WAVE.maxEnemiesOnScreen`.
 * - **Covers every pattern**: the first 7 waves walk {@link PATTERNS} in
 *   order, so any chain of `waveCount >= 7` uses all 7; later waves pick
 *   freely from the same list.
 * - **Respects `totalShips` as a soft cap**: the remaining budget is shared
 *   evenly across the waves still to come, so the chain never overshoots the
 *   budget, and when the budget is tighter than the wave count it still emits
 *   the full chain at `count = 1` rather than stopping early.
 *
 * Fully deterministic: two calls with equal-seeded `Rng` return deep-equal
 * output. `index` is 0-based.
 */
export function buildLevelWaves(rng: Rng, waveCount: number, totalShips: number): WaveSpec[] {
  const n = Math.max(0, Math.floor(fin(waveCount)));
  const budget = Math.max(0, Math.floor(fin(totalShips)));
  const out: WaveSpec[] = [];
  let spent = 0;
  for (let i = 0; i < n; i++) {
    const p = n > 1 ? i / (n - 1) : 1;
    const archetype = rng.pick(archetypePool(p));
    const pattern = i < PATTERNS.length ? PATTERNS[i] : rng.pick(PATTERNS);
    let count = Math.round(4 + p * 9 + rng.int(-1, 2));
    count = Math.max(2, Math.min(count, WAVE.maxEnemiesOnScreen));
    // Soft cap: share the remaining ship budget evenly across the waves that
    // are still to come, so the chain never overshoots `totalShips` but also
    // never stops early when the budget is tighter than the wave count.
    const remaining = budget - spent;
    const wavesLeft = n - i;
    count = Math.min(count, Math.max(1, Math.floor(remaining / wavesLeft)));
    spent += count;
    out.push({
      index: i,
      archetype,
      count,
      pattern,
      telegraphS:
        WAVE.spawnCadenceMinS +
        p * (WAVE.spawnCadenceMaxS - WAVE.spawnCadenceMinS) * 0.5 +
        rng.range(0, 0.35),
      maxDurationS: WAVE.maxDurationS + p * 8,
    });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Entry choreography
// ---------------------------------------------------------------------------

/** Live entry flight. See {@link Path2DEntry} for the write-`t`/read-`pos` contract. */
class EntryFlight implements Path2DEntry {
  private readonly path: Path2D;
  private readonly p: Vec2 = { x: 0, y: 0 };
  private readonly q: Vec2 = { x: 0, y: 0 };
  private readonly tan: Vec2 = { x: 0, y: -1 };
  private raw = 0;

  constructor(path: Path2D) {
    this.path = path;
    this.refresh();
  }

  get t(): number {
    return this.raw;
  }

  set t(v: number) {
    this.raw = clamp01(fin(v));
    this.refresh();
  }

  /** Shared, mutated point on the entry curve. Copy it if you need to keep it. */
  get pos(): Vec2 {
    return this.p;
  }

  /** Heading in degrees of the entry curve at the current `t`. */
  get heading(): number {
    return Math.atan2(this.tan.y, this.tan.x) * DEG_PER_RAD;
  }

  get done(): boolean {
    return this.raw >= 1;
  }

  private refresh(): void {
    this.path.atInto(this.raw, this.p);
    this.path.atInto(Math.min(1, this.raw + 1 / 512), this.q);
    const dx = this.q.x - this.p.x;
    const dy = this.q.y - this.p.y;
    const l = Math.hypot(dx, dy);
    if (l > 1e-9) {
      this.tan.x = dx / l;
      this.tan.y = dy / l;
    } else {
      this.tan.x = 0;
      this.tan.y = -1;
    }
  }
}

/**
 * Choreograph a spawn flying from off-screen into a formation slot.
 *
 * The route is a cubic bezier whose control points bow off the straight
 * from-to line by a seeded amount, so different enemies peel into their slots
 * from different angles instead of sliding along one identical diagonal. The
 * bow is capped at 4 world units and at 30% of the travel distance, which
 * keeps coincident `from`/`slot` inputs degenerate-but-finite.
 *
 * The caller drives progress by writing `entry.t`; `pos`, `heading` and
 * `done` follow from it.
 */
export function entryPath(from: Vec2, slot: Vec2, rng: Rng): Path2DEntry {
  const p0 = { x: fin(from.x), y: fin(from.y) };
  const p3 = { x: fin(slot.x), y: fin(slot.y) };
  const dx = p3.x - p0.x;
  const dy = p3.y - p0.y;
  const d = Math.max(1e-6, Math.hypot(dx, dy));
  const nx = -dy / d;
  const ny = dx / d;
  const bow = rng.range(-1, 1) * Math.min(4, d * 0.3);
  const p1 = { x: p0.x + dx * 0.33 + nx * bow, y: p0.y + dy * 0.33 + ny * bow };
  const p2 = { x: p0.x + dx * 0.72 + nx * bow * 0.4, y: p0.y + dy * 0.72 + ny * bow * 0.4 };
  return new EntryFlight(bezierPath(p0, p1, p2, p3));
}
