/**
 * VOID HUNTER 3D — pure 2D curve / path math.
 *
 * Port of the pygame project's `src/movement/` package (bezier, cardioid,
 * epicycloid, hypocycloid, lemniscate, lissajous, orbital, rose, parallel,
 * waypoint). This module has **zero rendering and zero three.js**: it only
 * turns numbers into numbers.
 *
 * World convention (matches `src/core/settings.ts`):
 *   +Y is UP — the top of the screen, where enemies spawn.
 *   -Y is DOWN — the direction of play.
 *   The playfield spans x in [-10, 10] and y in [-15, 15] world units.
 *   Angles are degrees everywhere in the public API, radians internally.
 *
 * ARC-LENGTH PARAMETERIZATION
 * ===========================
 * Every {@link Path2D} is parameterized by **normalized arc length**, never by
 * the raw parameter of the underlying curve. The constructor samples the raw
 * sampler {@link ARC_LUT_SAMPLES} (512) times and accumulates chord lengths.
 * `at(t)` binary-searches that cumulative table and linearly interpolates
 * between the two bracketing samples. Consequences:
 *
 *   - Walking `t` from 0 to 1 at a constant rate covers distance at a constant
 *     rate. That is what makes a formation read as choreographed instead of
 *     racing through the tight parts of a loop and crawling through the flat
 *     parts.
 *   - The raw parameter is deliberately *not* exposed. For a cubic bezier,
 *     raw parameter 0.5 is the curve's midpoint but NOT its half-distance
 *     point.
 *   - Accuracy: 512 samples over a playfield-scale path keeps the chord error
 *     far below 0.01 world units (< 0.2 original pixels at PX = 0.0625). The
 *     only place a visible shortcut survives is a polyline corner or a curve
 *     cusp, where a point-sampled representation cannot do better than cutting
 *     the turn by a fraction of one table cell.
 *
 * Degenerate inputs never produce NaN/Infinity: `r = 0`, coincident control
 * points and zero-length polylines all collapse to a zero-length path whose
 * `at()` returns a finite point and whose tangent is a finite fallback.
 */

/** A point in the XY play plane. */
export interface Vec2 {
  x: number;
  y: number;
}

/** An axis-aligned bounding box. `x0`/`y0` are the minima, `x1`/`y1` the maxima. */
export interface Rect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Evaluates a curve at raw parameter `t` in [0, 1]. */
export type Sampler = (t: number) => Vec2;

// ---------------------------------------------------------------------------
// Internal constants and small numeric guards
// ---------------------------------------------------------------------------

/**
 * Samples per arc-length lookup table. Higher = more uniform and more exact,
 * at 3 float64s (24 bytes) per sample per path.
 *
 * 512 keeps the chord-vs-arc shortcut at polyline corners and curve cusps
 * below ~0.007 world units (about 0.1 original pixels) — invisible at
 * playfield scale, and cheap enough that a 24-member cloud of paths is still
 * only ~300 KB.
 */
const ARC_LUT_SAMPLES = 512;

/** Half-width of the central difference used by {@link Path2D.tangentAt}. */
const TANGENT_EPS = 1 / (ARC_LUT_SAMPLES * 2);

const TAU = Math.PI * 2;
const DEG_PER_RAD = 180 / Math.PI;

/** Anything below this is treated as zero (degenerate segment, cusp, ...). */
const EPS = 1e-12;

/** Identity remap; compared by reference to detect "no t-remap installed". */
const IDENTITY: (t: number) => number = (t) => t;

/**
 * Coerce any scalar to a finite number, substituting `fallback` for NaN/Inf.
 * Every public entry point funnels its arguments through this so that no
 * input, however degenerate, can propagate NaN into the simulation.
 */
function fin(v: number, fallback = 0): number {
  return Number.isFinite(v) ? v : fallback;
}

// ---------------------------------------------------------------------------
// Vector helpers
// ---------------------------------------------------------------------------

/** Build a {@link Vec2}; non-finite components become 0. */
export function vec(x: number, y: number): Vec2 {
  return { x: fin(x), y: fin(y) };
}

/** Linear interpolation `a -> b`. `t` is not clamped. */
export function lerp(a: Vec2, b: Vec2, t: number): Vec2 {
  const u = fin(t);
  return { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u };
}

/** Component-wise sum. */
export function add(a: Vec2, b: Vec2): Vec2 {
  return { x: a.x + b.x, y: a.y + b.y };
}

/** Component-wise difference `a - b`. */
export function sub(a: Vec2, b: Vec2): Vec2 {
  return { x: a.x - b.x, y: a.y - b.y };
}

/** Multiply both components by `s`. */
export function scale(a: Vec2, s: number): Vec2 {
  const k = fin(s);
  return { x: a.x * k, y: a.y * k };
}

/** Euclidean length. Always finite. */
export function len(a: Vec2): number {
  return Math.hypot(fin(a.x), fin(a.y));
}

/**
 * Unit vector in the direction of `a`.
 * Degenerate (zero-length) input returns straight down `(0, -1)`, the
 * direction of play, so a cusp never yields NaN.
 */
export function norm(a: Vec2): Vec2 {
  const l = Math.hypot(fin(a.x), fin(a.y));
  if (!(l > EPS)) return { x: 0, y: -1 };
  return { x: a.x / l, y: a.y / l };
}

/** Euclidean distance between two points. */
export function dist(a: Vec2, b: Vec2): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

/**
 * Rotate `p` counter-clockwise by `deg` degrees in the +Y-up world frame.
 * Non-finite input is treated as a 0 degree rotation.
 */
export function rotate(p: Vec2, deg: number): Vec2 {
  const x = fin(p.x);
  const y = fin(p.y);
  const a = (fin(deg) * Math.PI) / 180;
  if (a === 0) return { x, y };
  const c = Math.cos(a);
  const s = Math.sin(a);
  return { x: x * c - y * s, y: x * s + y * c };
}

/**
 * Signed shortest rotation from `fromDeg` to `toDeg`, wrapped to (-180, 180].
 * Exactly opposite headings report +180 rather than -180 so that smoothing
 * code never stalls on a tie.
 */
export function angleDelta(fromDeg: number, toDeg: number): number {
  const from = fin(fromDeg);
  const to = fin(toDeg);
  let d = (to - from) % 360;
  if (d <= -180) d += 360;
  else if (d > 180) d -= 360;
  return d;
}

/**
 * Wrap any angle in degrees to (-180, 180]. An angle that is smoothed by
 * accumulating `angleDelta` can walk arbitrarily far from zero over a long
 * session; wrapping keeps it bounded and readable without changing any
 * behaviour, since only its sin/cos are ever consumed.
 */
export function wrapDeg(deg: number): number {
  const d = fin(deg) % 360;
  return d <= -180 ? d + 360 : d > 180 ? d - 360 : d;
}

/** Clamp to [0, 1]; NaN becomes 0. */
export function clamp01(t: number): number {
  if (Number.isNaN(t)) return 0;
  if (t <= 0) return 0;
  return t >= 1 ? 1 : t;
}

/** Smooth 0->1->0 ramp, `0.5 - 0.5*cos(pi*t)`. */
export function easeInOutSine(t: number): number {
  return 0.5 - 0.5 * Math.cos(Math.PI * clamp01(t));
}

/** Fast start, long settle: `1 - (1-t)^3`. */
export function easeOutCubic(t: number): number {
  const u = 1 - clamp01(t);
  return 1 - u * u * u;
}

/** Symmetric cubic ease, accelerating then decelerating. */
export function easeInOutCubic(t: number): number {
  const u = clamp01(t);
  return u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
}

/** Axis-aligned bounds of a point cloud. An empty list yields the origin box. */
export function boundsOf(points: Vec2[]): Rect {
  if (points.length === 0) return { x0: 0, y0: 0, x1: 0, y1: 0 };
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const p of points) {
    const x = fin(p.x);
    const y = fin(p.y);
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  return { x0, y0, x1, y1 };
}

// ---------------------------------------------------------------------------
// Path2D
// ---------------------------------------------------------------------------

/**
 * A finite-length 2D curve with normalized **arc-length** parameterization.
 *
 * Build one with any of the factory functions below, or wrap a custom
 * `sampler` in `new Path2D(sampler, { closed })`.
 *
 * The arc-length table is built once in the constructor. Lookups afterwards
 * are O(log 512) and allocate nothing when {@link Path2D.atInto} is used.
 */
export class Path2D {
  /** The raw parameter-space sampler this path was built from. */
  readonly sampler: Sampler;

  /** True when the curve returns to its start over `t` in [0, 1]. */
  readonly closed: boolean;

  /**
   * Approximate total arc length in world units. Taken from `opts.length` when
   * the caller knows an exact analytic value, otherwise from the
   * {@link ARC_LUT_SAMPLES}-sample polyline approximation of the curve.
   */
  readonly length: number;

  private readonly lutX: Float64Array;
  private readonly lutY: Float64Array;
  private readonly cum: Float64Array;
  private readonly total: number;

  /**
   * Optional remap applied to the normalized arc-length parameter *after*
   * reparameterization. Installed only by {@link Path2D.remap} (used by
   * {@link waypointPath}); the identity by reference otherwise, so the common
   * case costs one reference comparison.
   */
  private map: (t: number) => number;

  /**
   * @param sampler Raw parameter-space curve function. Its output is
   *   sanitized: non-finite components and thrown errors become `(0, 0)`.
   * @param opts `closed` documents whether `sampler(1) === sampler(0)`;
   *   `length` overrides the measured arc length.
   */
  constructor(sampler: Sampler, opts?: { length?: number; closed?: boolean }) {
    this.sampler = sampler;
    this.closed = opts?.closed ?? false;
    this.map = IDENTITY;

    const n = ARC_LUT_SAMPLES;
    const lutX = new Float64Array(n);
    const lutY = new Float64Array(n);
    const cum = new Float64Array(n);
    let acc = 0;
    let px = 0;
    let py = 0;
    for (let i = 0; i < n; i++) {
      let x = 0;
      let y = 0;
      try {
        const p = sampler(i / (n - 1));
        x = fin(p.x);
        y = fin(p.y);
      } catch {
        x = 0;
        y = 0;
      }
      if (i > 0) acc += Math.hypot(x - px, y - py);
      lutX[i] = x;
      lutY[i] = y;
      cum[i] = acc;
      px = x;
      py = y;
    }
    this.lutX = lutX;
    this.lutY = lutY;
    this.cum = cum;
    this.total = acc;

    const hint = opts?.length;
    this.length = hint !== undefined && Number.isFinite(hint) ? hint : acc;
  }

  /**
   * Internal: returns a path identical to `base` except that the normalized
   * arc-length parameter is remapped through `map` before lookup.
   *
   * This is how {@link waypointPath} applies an easing curve *after*
   * arc-length reparameterization. Baking the easing into the sampler instead
   * would be pointless: reparameterizing by arc length would immediately undo
   * it, because uniform arc length means uniform speed by construction.
   *
   * @internal
   */
  static remap(base: Path2D, map: (t: number) => number): Path2D {
    const p = new Path2D(base.sampler, { closed: base.closed, length: base.length });
    p.map = map;
    return p;
  }

  /** Point at normalized arc length `t` in [0, 1]. Allocates the result. */
  at(t: number): Vec2 {
    const out: Vec2 = { x: 0, y: 0 };
    this.atInto(t, out);
    return out;
  }

  /**
   * Allocation-free {@link Path2D.at}: writes into `out` and returns it.
   * Used by the formation layer, which must not allocate per slot per frame.
   */
  atInto(t: number, out: Vec2): Vec2 {
    const q = clamp01(this.map(clamp01(fin(t))));
    if (!(this.total > EPS)) {
      out.x = this.lutX[0];
      out.y = this.lutY[0];
      return out;
    }
    const cum = this.cum;
    // Largest i with cum[i] <= q * total; lo ends in [0, n-2].
    let lo = 0;
    let hi = ARC_LUT_SAMPLES - 1;
    while (lo < hi - 1) {
      const mid = (lo + hi) >> 1;
      if (cum[mid] <= q * this.total) lo = mid;
      else hi = mid;
    }
    const seg = cum[hi] - cum[lo];
    const u = seg > EPS ? Math.min(1, Math.max(0, (q * this.total - cum[lo]) / seg)) : 0;
    out.x = this.lutX[lo] + (this.lutX[hi] - this.lutX[lo]) * u;
    out.y = this.lutY[lo] + (this.lutY[hi] - this.lutY[lo]) * u;
    return out;
  }

  /**
   * Unit tangent at normalized arc length `t`, from a central difference.
   * `t = 0` and `t = 1` fall back to a one-sided difference, and a fully
   * degenerate path returns straight down `(0, -1)`. Never NaN.
   */
  tangentAt(t: number): Vec2 {
    const c = clamp01(fin(t));
    const a = this.at(c - TANGENT_EPS);
    const b = this.at(c + TANGENT_EPS);
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const l = Math.hypot(dx, dy);
    if (!(l > EPS)) return { x: 0, y: -1 };
    return { x: dx / l, y: dy / l };
  }

  /**
   * Heading in degrees for orienting a sprite along the path:
   * `atan2(dy, dx)` in the +Y-up frame, so heading grows counter-clockwise
   * and straight down is -90.
   */
  headingAt(t: number): number {
    const tan = this.tangentAt(t);
    return Math.atan2(tan.y, tan.x) * DEG_PER_RAD;
  }

  /**
   * Evenly spaced points along the path, inclusive of both ends.
   * `n` is clamped to at least 1; `n = 1` returns just the start point.
   */
  sample(n = 64): Vec2[] {
    const k = Math.max(1, Math.floor(fin(n, 64)));
    const out: Vec2[] = [];
    for (let i = 0; i < k; i++) out.push(this.at(i / (k - 1)));
    return out;
  }
}

// ---------------------------------------------------------------------------
// Curve families
// ---------------------------------------------------------------------------

/**
 * Cubic bezier through `p0`, `p1`, `p2`, `p3`:
 * `B(t) = (1-t)^3 p0 + 3(1-t)^2 t p1 + 3(1-t) t^2 p2 + t^3 p3`.
 * Open; coincident control points simply collapse the curve.
 */
export function bezierPath(p0: Vec2, p1: Vec2, p2: Vec2, p3: Vec2): Path2D {
  const ax = fin(p0.x);
  const ay = fin(p0.y);
  const bx = fin(p1.x);
  const by = fin(p1.y);
  const cx = fin(p2.x);
  const cy = fin(p2.y);
  const dx = fin(p3.x);
  const dy = fin(p3.y);
  return new Path2D((t) => {
    const u = 1 - t;
    const uu = u * u;
    const tt = t * t;
    return {
      x: uu * u * ax + 3 * uu * t * bx + 3 * u * tt * cx + tt * t * dx,
      y: uu * u * ay + 3 * uu * t * by + 3 * u * tt * cy + tt * t * dy,
    };
  });
}

/**
 * Quadratic bezier `Q(t) = (1-t)^2 p0 + 2(1-t) t p1 + t^2 p2`. Open.
 */
export function quadraticPath(p0: Vec2, p1: Vec2, p2: Vec2): Path2D {
  const ax = fin(p0.x);
  const ay = fin(p0.y);
  const bx = fin(p1.x);
  const by = fin(p1.y);
  const cx = fin(p2.x);
  const cy = fin(p2.y);
  return new Path2D((t) => {
    const u = 1 - t;
    return {
      x: u * u * ax + 2 * u * t * bx + t * t * cx,
      y: u * u * ay + 2 * u * t * by + t * t * cy,
    };
  });
}

/**
 * Straight segments through `points`, in order.
 *
 * The raw parameter is spread **uniformly across segments** (not by segment
 * length); {@link Path2D} then reparameterizes by arc length anyway, so the
 * caller still sees constant-speed motion. A closed polyline wraps back to
 * `points[0]`. Fewer than two points yields a zero-length path at that point.
 */
export function polylinePath(points: Vec2[], closed = false): Path2D {
  const pts = points.map((p) => ({ x: fin(p.x), y: fin(p.y) }));
  if (pts.length === 0) {
    return new Path2D(() => ({ x: 0, y: 0 }), { closed: false });
  }
  if (pts.length === 1) {
    const only = pts[0];
    return new Path2D(() => ({ x: only.x, y: only.y }), { closed: false });
  }
  const last = pts.length - 1;
  return new Path2D(
    (t) => {
      if (closed) {
        const seg = t * pts.length;
        const i = Math.min(pts.length - 1, Math.floor(seg));
        const f = seg - i;
        const a = pts[i];
        const b = pts[(i + 1) % pts.length];
        return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f };
      }
      const seg = t * last;
      const i = Math.min(last - 1, Math.floor(seg));
      const f = seg - i;
      const a = pts[i];
      const b = pts[i + 1];
      return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f };
    },
    { closed },
  );
}

/**
 * A waypoint route: straight legs between `points`, with an optional easing
 * curve that changes the *pacing* along the route.
 *
 * `easing` is applied to the normalized arc-length parameter after
 * reparameterization, so it genuinely speeds the ship up and slows it down
 * (an ease-in curve would otherwise be silently cancelled by the constant
 * speed of arc-length parameterization). It must map [0, 1] into [0, 1];
 * anything outside is clamped.
 *
 * Defaults to {@link easeInOutSine}, which makes a ship settle into each leg
 * and surge between waypoints.
 */
export function waypointPath(
  points: Vec2[],
  closed = false,
  easing: (t: number) => number = easeInOutSine,
): Path2D {
  const base = polylinePath(points, closed);
  return Path2D.remap(base, easing);
}

/**
 * Cardioid (heart) curve, `r = a(2 cos t - cos 2t)`:
 * `x = a(2 cos T - cos 2T)`, `y = a(2 sin T - sin 2T)`, with `T = 2*pi*t`.
 * Always closed. `scale <= 0` collapses it to the origin (zero length, not NaN).
 */
export function cardioidPath(scale: number, phase = 0): Path2D {
  const a = fin(scale);
  const p = fin(phase);
  return new Path2D(
    (t) => {
      const th = TAU * t + p;
      return {
        x: a * (2 * Math.cos(th) - Math.cos(2 * th)),
        y: a * (2 * Math.sin(th) - Math.sin(2 * th)),
      };
    },
    { closed: true },
  );
}

/**
 * Epicycloid — a circle of radius `r` rolling outside a circle of radius
 * `R = k*r`:
 * `x = (R+r) cos T - r cos((R+r) T / r)`, `y = (R+r) sin T - r sin((R+r) T / r)`,
 * which reduces to `x = r(k+1) cos T - r cos((k+1)T)` in the (r, k) parameter
 * form used here, with `T = 2*pi*t`.
 *
 * `k` is the cusp count (`k = 1` is exactly a cardioid). Closed only when `k`
 * is an integer, since the curve repeats every `2*pi / (k+1)` of `T`.
 * `r = 0` collapses the path to the origin.
 */
export function epicycloidPath(r: number, k: number, phase = 0): Path2D {
  const rr = fin(r);
  const kk = fin(k);
  const p = fin(phase);
  const a = rr * (kk + 1);
  const w = kk + 1;
  return new Path2D(
    (t) => {
      const th = TAU * t + p;
      return {
        x: a * Math.cos(th) - rr * Math.cos(w * th),
        y: a * Math.sin(th) - rr * Math.sin(w * th),
      };
    },
    { closed: Number.isInteger(kk) },
  );
}

/**
 * Hypocycloid (spirograph) — a circle of radius `r` rolling *inside* a circle
 * of radius `R = k*r`:
 * `x = (R-r) cos T + r cos((R-r) T / r)`, `y = (R-r) sin T - r sin((R-r) T / r)`,
 * i.e. `x = r(k-1) cos T + r cos((k-1)T)` in the (r, k) form used here.
 *
 * `k` is the cusp count. `k = 1` is the degenerate case (every term cancels and
 * the path is a single point); `k <= 0` likewise collapses safely. Closed only
 * for integer `k`.
 */
export function hypocycloidPath(r: number, k: number, phase = 0): Path2D {
  const rr = fin(r);
  const kk = fin(k);
  const p = fin(phase);
  const m = rr * (kk - 1);
  const w = kk - 1;
  return new Path2D(
    (t) => {
      const th = TAU * t + p;
      return {
        x: m * Math.cos(th) + rr * Math.cos(w * th),
        y: m * Math.sin(th) - rr * Math.sin(w * th),
      };
    },
    { closed: Number.isInteger(kk) },
  );
}

/**
 * Lemniscate (figure eight), Bernoulli form, matching the pygame original:
 * `x = a cos T / (1 + sin^2 T)`, `y = a sin T cos T / (1 + sin^2 T)`,
 * with `T = 2*pi*t`. The denominator is always >= 1, so the curve is defined
 * everywhere. Always closed. Note the lobes run along the X axis.
 */
export function lemniscatePath(a: number, phase = 0): Path2D {
  const s = fin(a);
  const p = fin(phase);
  return new Path2D(
    (t) => {
      const th = TAU * t + p;
      const st = Math.sin(th);
      const ct = Math.cos(th);
      const d = 1 + st * st;
      return { x: (s * ct) / d, y: (s * st * ct) / d };
    },
    { closed: true },
  );
}

/**
 * Lissajous curve with frequency ratio `a : b`.
 *
 * Convention (the generalized form of `x = A sin(T)`, `y = B sin(2T + delta)`):
 * ```
 * x = scale * sin(a*T + phase)
 * y = scale * (b/a) * sin(b*T + delta + phase)
 * ```
 * so `a = 3, b = 2` is the classic 3:2 butterfly, and the `b/a` factor keeps
 * the figure inside its `scale` bounding box. `T = 2*pi*t`, `phase` is in
 * radians, `deltaDeg` in degrees. `a = 0` is clamped to 3 (a zero frequency
 * would make the Y amplitude infinite). Closed only when both `a` and `b` are
 * integers.
 */
export function lissajousPath(
  a: number,
  b: number,
  deltaDeg: number,
  scale: number,
  phase = 0,
): Path2D {
  const fa = fin(a, 3) === 0 ? 3 : fin(a, 3);
  const fb = fin(b, 3);
  const delta = (fin(deltaDeg) * Math.PI) / 180;
  const s = fin(scale);
  const p = fin(phase);
  const ya = s * (fb / fa);
  return new Path2D(
    (t) => {
      const th = TAU * t;
      return { x: s * Math.sin(fa * th + p), y: ya * Math.sin(fb * th + delta + p) };
    },
    { closed: Number.isInteger(fa) && Number.isInteger(fb) },
  );
}

/**
 * Rose curve `r = scale * cos(k*T)`, drawn as
 * `x = r cos T`, `y = r sin T` with `T = 2*pi*t`.
 *
 * Closure over a single `2*pi` turn requires `k` to be an integer (both odd
 * and even k close — even k simply retraces every petal). A non-integer `k`
 * does **not** close and is reported as `closed === false`. `k = 0` is a
 * circle.
 */
export function rosePath(k: number, scale: number, phase = 0): Path2D {
  const kk = fin(k);
  const s = fin(scale);
  const p = fin(phase);
  return new Path2D(
    (t) => {
      const th = TAU * t + p;
      const r = s * Math.cos(kk * th);
      return { x: r * Math.cos(th), y: r * Math.sin(th) };
    },
    { closed: Number.isInteger(kk) },
  );
}

/**
 * Elliptical orbit around `(cx, cy)` with radii `(rx, ry)`:
 * `x = cx + rx cos(w*T + phase)`, `y = cy + ry sin(w*T + phase)`,
 * `T = 2*pi*t`, `w = omega` turns per traversal.
 *
 * Positive `omega` sweeps counter-clockwise in the +Y-up frame. Closed only
 * when `omega` is a non-zero integer number of turns. Note this path orbits
 * forever by construction; wave choreography must bound its traversal.
 */
export function orbitalPath(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  omega: number,
  phase = 0,
): Path2D {
  const x0 = fin(cx);
  const y0 = fin(cy);
  const ax = fin(rx);
  const ay = fin(ry);
  const w = fin(omega);
  const p = fin(phase);
  return new Path2D(
    (t) => {
      const th = TAU * w * t + p;
      return { x: x0 + ax * Math.cos(th), y: y0 + ay * Math.sin(th) };
    },
    { closed: Number.isInteger(w) && Math.abs(w) >= 1 },
  );
}

/**
 * Circular orbit around `(cx, cy)` of radius `r`, `omega` turns per traversal.
 * Special case of {@link orbitalPath} with `rx = ry = r`.
 */
export function circlePath(
  cx: number,
  cy: number,
  r: number,
  omega: number,
  phase = 0,
): Path2D {
  const rad = fin(r);
  return orbitalPath(cx, cy, rad, rad, omega, phase);
}

/**
 * Helix running along the **Y axis**, which is how it reads in a vertical
 * shmup: the ship corkscrews around a vertical axis while descending from
 * `y0` down to `y1`.
 *
 * `x = r cos(2*pi*turns*t + phase)`, `y = lerp(y0, y1, t)`. Pass `y1 < y0` for
 * a downward run. `pitch` is the Y distance covered per turn and is used only
 * when the caller leaves `y0 === y1`; otherwise the explicit endpoints win.
 *
 * Always open — the Y sweep makes closure impossible — and safe for `r = 0`
 * and `turns = 0` (both degenerate to a straight descending line, no NaN).
 */
export function helixPath(
  r: number,
  pitch: number,
  turns: number,
  y0: number,
  y1: number,
  phase = 0,
): Path2D {
  const rad = fin(r);
  const tw = fin(turns);
  const top = fin(y0);
  const bot = fin(y1);
  const p = fin(phase);
  const dy = bot !== top ? bot - top : fin(pitch) * tw;
  return new Path2D(
    (t) => {
      const th = TAU * tw * t + p;
      return { x: rad * Math.cos(th), y: top + dy * t };
    },
    { closed: false },
  );
}

/**
 * Catmull-Rom spline through `points`, using the standard uniform Hermite
 * form with tangents `m1 = tension * (p2 - p0)` and `m2 = tension * (p3 - p1)`.
 *
 * `tension = 0.5` is the classic Catmull-Rom; `0` degenerates to straight
 * lines, values above `1` overshoot. Endpoints are handled by duplicating the
 * first/last point, so an open spline starts and ends exactly on the data.
 * Fewer than two points yields a zero-length path.
 */
export function catmullRomPath(points: Vec2[], closed = false, tension = 0.5): Path2D {
  const pts = points.map((p) => ({ x: fin(p.x), y: fin(p.y) }));
  if (pts.length < 2) {
    const only = pts[0] ?? { x: 0, y: 0 };
    return new Path2D(() => ({ x: only.x, y: only.y }), { closed: false });
  }
  const k = Math.min(1, Math.max(0, fin(tension, 0.5)));
  const n = pts.length;
  const ptAt = (i: number): Vec2 => {
    if (closed) return pts[((i % n) + n) % n];
    return pts[i < 0 ? 0 : i > n - 1 ? n - 1 : i];
  };
  return new Path2D(
    (t) => {
      const segs = closed ? n : n - 1;
      const seg = Math.min(segs - 1, Math.floor(t * segs));
      const u = clamp01(t * segs - seg);
      const p0 = ptAt(seg - 1);
      const p1 = ptAt(seg);
      const p2 = ptAt(seg + 1);
      const p3 = ptAt(seg + 2);
      const u2 = u * u;
      const u3 = u2 * u;
      const h00 = 2 * u3 - 3 * u2 + 1;
      const h10 = u3 - 2 * u2 + u;
      const h01 = -2 * u3 + 3 * u2;
      const h11 = u3 - u2;
      return {
        x: h00 * p1.x + h10 * k * (p2.x - p0.x) + h01 * p2.x + h11 * k * (p3.x - p1.x),
        y: h00 * p1.y + h10 * k * (p2.y - p0.y) + h01 * p2.y + h11 * k * (p3.y - p1.y),
      };
    },
    { closed },
  );
}
