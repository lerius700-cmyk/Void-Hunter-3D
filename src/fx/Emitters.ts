/**
 * VOID HUNTER 3D — effect recipes.
 *
 * Where the pygame build had one `explode` per enemy size, every event here is
 * a *layered* effect: a white core flash, a fire ball, cooling smoke, sharp
 * sparks, tumbling debris and a shockwave ring, each with its own timing curve.
 * Layering is what makes a kill read as an event rather than a sprite
 * disappearing.
 *
 * All of it routes through the analytic `ParticleSystem`, so these recipes are
 * just parameter sets — the per-frame cost is zero.
 */
import * as THREE from 'three';
import { PKind, type ParticleSystem } from './ParticleSystem';
import { ExplosionSprites } from './ExplosionSprites';

const C = {
  white: new THREE.Color(1, 1, 1),
  hot: new THREE.Color(1.0, 0.86, 0.55),
  fire1: new THREE.Color(1.0, 0.55, 0.14),
  fire2: new THREE.Color(1.0, 0.82, 0.32),
  smoke: new THREE.Color(0.32, 0.3, 0.38),
  spark: new THREE.Color(1.0, 0.9, 0.6),
  ion: new THREE.Color(0.35, 0.82, 1.0),
  ionBright: new THREE.Color(0.75, 0.95, 1.0),
  danger: new THREE.Color(1.0, 0.24, 0.18),
  gold: new THREE.Color(1.0, 0.82, 0.32),
  magenta: new THREE.Color(1.0, 0.32, 0.82),
  violet: new THREE.Color(0.68, 0.42, 1.0),
  green: new THREE.Color(0.45, 0.95, 0.5),
};

export interface FxContext {
  ps: ParticleSystem;
  rnd?: () => number;
  /**
   * Frame-animated explosion sprites. Optional so the recipes stay callable
   * from tests and from any context that has not built the pool; when it is
   * missing, the fireball layers fall back to the particle bursts below.
   */
  boom?: ExplosionSprites;
}

const r = (ctx: FxContext) => ctx.rnd ?? Math.random;

// ---------------------------------------------------------------------------
// Impacts
// ---------------------------------------------------------------------------

/** Bullet-on-hull spark. Small, fast, directional. */
export function impact(ctx: FxContext, x: number, y: number, z: number, color = C.ion): void {
  const rnd = r(ctx);
  ctx.ps.burst(7, {
    x, y, z,
    speed: 5.5, speedJitter: 0.8, shape: 'sphere',
    color, color2: C.white,
    size: 0.16, sizeJitter: 0.6, life: 0.22, lifeJitter: 0.5,
    drag: 5, kind: PKind.Spark, rnd,
  });
  ctx.ps.emit({
    x, y, z,
    color: C.white, color2: color,
    size: 0.55, life: 0.11, drag: 8, kind: PKind.Flash,
  });
}

/** A hull taking damage: bigger, with a lingering flash. */
export function hullHit(ctx: FxContext, x: number, y: number, z: number, color = C.hot): void {
  const rnd = r(ctx);
  ctx.ps.burst(12, {
    x, y, z,
    speed: 7, speedJitter: 0.7, shape: 'sphere',
    color, color2: C.danger,
    size: 0.22, sizeJitter: 0.7, life: 0.3, lifeJitter: 0.6,
    drag: 4.2, kind: PKind.Spark, rnd,
  });
  ctx.ps.emit({ x, y, z, color: C.white, color2: color, size: 0.9, life: 0.16, drag: 7, kind: PKind.Flash });
  ctx.ps.burst(4, {
    x, y, z,
    speed: 1.6, speedJitter: 0.5, shape: 'sphere',
    color: C.smoke, color2: C.smoke,
    size: 0.5, sizeJitter: 0.4, life: 0.6, lifeJitter: 0.4,
    drag: 2.4, gravity: 1.2, kind: PKind.Fire, rnd,
  });
}

// ---------------------------------------------------------------------------
// Explosions — the signature effect
// ---------------------------------------------------------------------------

export interface ExplodeOpts {
  x: number;
  y: number;
  z?: number;
  /** 1 ≈ scout, 3 ≈ heavy, 8 ≈ boss. Drives every layer. */
  scale: number;
  color?: THREE.Color;
  /** Add a ground-plane shockwave ring. */
  ring?: boolean;
  /** Number of debris sparks multiplier. */
  density?: number;
  /**
   * Multiplier for the frame-animation durations. 1 is normal play; a capture
   * harness passes a large value so each atlas frame is on screen long enough
   * to photograph, which a ~0.5 s detonation never is under a software
   * rasteriser. It MULTIPLIES the durations: bigger value, slower animation.
   */
  durationScale?: number;
}

/**
 * Layered explosion. Layers, in order of visual importance:
 *   1. shockwave ring (reads the impact area instantly)
 *   2. white core flash (the "pop")
 *   3. fire ball — frame-animated sprite if the pool exists, else a particle burst
 *   4. smoke puffs — a second, later sprite; the cloud that outlives the fire
 *   5. sparks — sharp, high-drag, gravity-affected shrapnel
 *   6. ember motes — slow, long-lived, they linger after the fire is gone
 */
export function explode(ctx: FxContext, o: ExplodeOpts): void {
  const rnd = r(ctx);
  const { ps } = ctx;
  const z = o.z ?? 0;
  const s = o.scale;
  const d = o.density ?? 1;
  const tint = o.color ?? C.hot;

  // 1 — shockwave
  if (o.ring !== false) {
    ps.emit({
      x: o.x, y: o.y, z,
      color: C.white, color2: tint,
      size: 1.4 * s, life: 0.34 + 0.05 * s, drag: 0.01, kind: PKind.ShockRing,
    });
  }

  // 2 — core flash
  ps.emit({
    x: o.x, y: o.y, z,
    color: C.white, color2: tint,
    size: 2.1 * s, life: 0.13 + 0.015 * s, drag: 6, kind: PKind.Flash,
  });

  // 3 + 4 — the frame-animated fireball and the smoke that outlives it.
  if (ctx.boom) {
    const ts = o.durationScale ?? 1;
    // The atlas frame is authored to fill its cell, so the quad is wider than
    // the visible fireball by roughly the cell padding.
    ctx.boom.spawn({
      x: o.x, y: o.y, z,
      size: 2.6 * s,
      duration: (0.42 + 0.06 * s) * ts,
      alpha: 1,
      color: tint,
      rotation: rnd() * Math.PI * 2,
      flip: rnd() < 0.5,
    });
    // The lingering cloud: later, larger, dimmer. Without a second instance the
    // fire just snaps out and the kill loses its tail.
    ctx.boom.spawn({
      x: o.x, y: o.y, z,
      size: 3.4 * s,
      duration: (0.62 + 0.1 * s) * ts,
      delay: (0.1 + 0.03 * s) * ts,
      alpha: 0.5,
      color: tint,
      rotation: rnd() * Math.PI * 2,
      flip: rnd() < 0.5,
    });
  } else {
    // 3 — fire ball
    ps.burst(Math.round(16 * d * Math.min(2.2, s)), {
      x: o.x, y: o.y, z,
      speed: 3.4 * s, speedJitter: 0.75, shape: 'sphere',
      color: C.fire2, color2: C.danger,
      size: 0.75 * s, sizeJitter: 0.6, life: 0.45 + 0.08 * s, lifeJitter: 0.5,
      drag: 3.4, gravity: -1.5, kind: PKind.Fire, rnd,
    });

    // 4 — smoke
    ps.burst(Math.round(9 * d * Math.min(2, s)), {
      x: o.x, y: o.y, z,
      speed: 1.9 * s, speedJitter: 0.9, shape: 'sphere',
      color: C.smoke, color2: new THREE.Color(0.1, 0.1, 0.14),
      size: 1.1 * s, sizeJitter: 0.7, life: 0.9 + 0.14 * s, lifeJitter: 0.5,
      drag: 2.0, gravity: 1.6, kind: PKind.Fire, rnd,
    });
  }

  // 5 — shrapnel
  ps.burst(Math.round(22 * d * Math.min(2.4, s)), {
    x: o.x, y: o.y, z,
    speed: 9.5 * s, speedJitter: 0.85, shape: 'sphere',
    color: C.spark, color2: C.danger,
    size: 0.2 * s, sizeJitter: 0.8, life: 0.55 + 0.1 * s, lifeJitter: 0.7,
    drag: 2.6, gravity: -7, kind: PKind.Spark, rnd,
  });

  // 6 — embers
  ps.burst(Math.round(10 * d * Math.min(2, s)), {
    x: o.x, y: o.y, z,
    speed: 2.2 * s, speedJitter: 1.0, shape: 'sphere',
    color: tint, color2: C.danger,
    size: 0.24 * s, sizeJitter: 0.5, life: 1.3 + 0.2 * s, lifeJitter: 0.6,
    drag: 1.4, gravity: -1.1, kind: PKind.Ion, rnd,
  });
}

/** Boss death: staged, multi-second, escalating. */
export function bossDeath(ctx: FxContext, x: number, y: number, scale: number, color: THREE.Color): void {
  const rnd = r(ctx);
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    const rr = 1.2 * scale * (0.4 + rnd() * 0.8);
    explode(
      { ...ctx, rnd },
      {
        x: x + Math.cos(a) * rr,
        y: y + Math.sin(a) * rr * 0.6,
        scale: scale * 0.55,
        color,
        ring: i % 2 === 0,
      },
    );
  }
  // Final white-out, then a slow ember cloud.
  ctx.ps.emit({ x, y, z: 0, color: C.white, color2: color, size: 9 * scale, life: 0.7, drag: 3, kind: PKind.Flash });
  ctx.ps.burst(90, {
    x, y, z: 0,
    speed: 7 * scale, speedJitter: 1.0, shape: 'sphere',
    color, color2: C.danger,
    size: 0.4 * scale, sizeJitter: 0.9, life: 2.2, lifeJitter: 0.7,
    drag: 1.1, gravity: -0.8, kind: PKind.Ion, rnd,
  });
}

// ---------------------------------------------------------------------------
// Player weapon FX
// ---------------------------------------------------------------------------

/** Muzzle flare at a gun port, oriented along `dirDeg`. */
export function muzzle(ctx: FxContext, x: number, y: number, z: number, dirDeg: number, color = C.ion): void {
  const rnd = r(ctx);
  ctx.ps.emit({ x, y, z, color: C.white, color2: color, size: 0.5, life: 0.07, drag: 10, kind: PKind.Muzzle });
  ctx.ps.burst(3, {
    x, y, z,
    speed: 4, speedJitter: 0.7, shape: 'cone', dirDeg, spread: 22,
    color, color2: C.white,
    size: 0.13, sizeJitter: 0.5, life: 0.14, lifeJitter: 0.5,
    drag: 7, kind: PKind.Spark, rnd,
  });
}

/** Continuous engine exhaust. Call every frame the engine is lit. */
export function engineExhaust(
  ctx: FxContext,
  x: number, y: number, z: number,
  vy: number, intensity: number,
  color: THREE.ColorRepresentation = C.ion,
): void {
  const rnd = r(ctx);
  ctx.ps.emit({
    x, y, z,
    vx: (rnd() - 0.5) * 0.6,
    vy: vy + (rnd() - 0.5) * 0.5,
    vz: (rnd() - 0.5) * 0.3,
    color: C.white, color2: color,
    size: 0.34 * intensity, life: 0.16, drag: 5, kind: PKind.Ion,
  });
}

/** The propulsion "wake" — a delayed afterglow that lags behind the ship. */
export function wake(ctx: FxContext, x: number, y: number, z: number, color = C.magenta): void {
  const rnd = r(ctx);
  ctx.ps.emit({
    x, y, z,
    vx: (rnd() - 0.5) * 0.8, vy: (rnd() - 0.5) * 0.8,
    color, color2: C.danger,
    size: 1.5, life: 0.75, drag: 2.6, kind: PKind.Wake,
  });
}

/** Laser beam sparks along the beam axis. */
export function laserSparks(ctx: FxContext, x: number, y: number, z: number): void {
  const rnd = r(ctx);
  ctx.ps.burst(2, {
    x, y, z,
    speed: 2.2, speedJitter: 1, shape: 'sphere',
    color: C.ionBright, color2: C.ion,
    size: 0.1, sizeJitter: 0.6, life: 0.14, lifeJitter: 0.5,
    drag: 6, kind: PKind.Spark, rnd,
  });
}

/** Missile launch puff. */
export function missileLaunch(ctx: FxContext, x: number, y: number, z: number): void {
  const rnd = r(ctx);
  ctx.ps.burst(14, {
    x, y, z,
    speed: 3.2, speedJitter: 0.8, shape: 'cone', dirDeg: -90, spread: 40,
    color: C.fire2, color2: C.smoke,
    size: 0.3, sizeJitter: 0.6, life: 0.42, lifeJitter: 0.5,
    drag: 4, kind: PKind.Fire, rnd,
  });
  ctx.ps.emit({ x, y, z, color: C.white, color2: C.fire1, size: 0.7, life: 0.1, drag: 8, kind: PKind.Flash });
}

/** Full-screen bomb: expanding ring + debris wall + light wash. */
export function bombBlast(ctx: FxContext, cx: number, cy: number, radius: number, color = C.magenta): void {
  const rnd = r(ctx);
  const n = 120;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const r0 = 0.2;
    ctx.ps.emit({
      x: cx + Math.cos(a) * r0,
      y: cy + Math.sin(a) * r0,
      z: (rnd() - 0.5) * 1.5,
      vx: Math.cos(a) * radius * 1.5,
      vy: Math.sin(a) * radius * 1.5,
      vz: (rnd() - 0.5) * radius * 0.6,
      color: i % 3 === 0 ? C.white : color,
      color2: C.danger,
      // Keep these as shards, not bokeh: at 0.5 the growth curve over their
      // 0.75s life balloons them into soft circles that read as lens blur
      // rather than as shrapnel.
      size: 0.3, life: 0.75,
      drag: 2.4, kind: i % 4 === 0 ? PKind.Spark : PKind.Fire,
    });
  }
  ctx.ps.emit({ x: cx, y: cy, z: 0, color: C.white, color2: color, size: 7, life: 0.45, drag: 2, kind: PKind.Flash });
  ctx.ps.emit({ x: cx, y: cy, z: 0, color: C.white, color2: color, size: radius * 1.6, life: 0.55, drag: 0.02, kind: PKind.ShockRing });
}

// ---------------------------------------------------------------------------
// Pickups & feedback
// ---------------------------------------------------------------------------

/** Powerup pickup: sparkle ring + rising motes. */
export function powerup(ctx: FxContext, x: number, y: number, color: THREE.Color): void {
  const rnd = r(ctx);
  ctx.ps.emit({ x, y, z: 0, color: C.white, color2: color, size: 1.1, life: 0.22, drag: 6, kind: PKind.Flash });
  ctx.ps.burst(14, {
    x, y, z: 0,
    speed: 3.4, speedJitter: 0.7, shape: 'ring',
    color, color2: C.white,
    size: 0.18, sizeJitter: 0.5, life: 0.45, lifeJitter: 0.5,
    drag: 4.5, gravity: 2.4, kind: PKind.Spark, rnd,
  });
}

/** Gold ring pickup (Star Fox style). */
export function goldRing(ctx: FxContext, x: number, y: number): void {
  const rnd = r(ctx);
  ctx.ps.emit({ x, y, z: 0, color: C.white, color2: C.gold, size: 1.4, life: 0.25, drag: 6, kind: PKind.Flash });
  ctx.ps.burst(18, {
    x, y, z: 0,
    speed: 2.6, speedJitter: 0.8, shape: 'ring',
    color: C.gold, color2: C.white,
    size: 0.2, sizeJitter: 0.5, life: 0.6, lifeJitter: 0.6,
    drag: 3.2, gravity: 3.0, kind: PKind.Spark, rnd,
  });
}

/** Electric arc used by shield hits and phase transitions. */
export function electric(ctx: FxContext, x: number, y: number, radius: number, color = C.ion): void {
  const rnd = r(ctx);
  const n = Math.round(8 + radius * 4);
  for (let i = 0; i < n; i++) {
    const a = rnd() * Math.PI * 2;
    const rr = radius * (0.3 + rnd() * 0.9);
    ctx.ps.emit({
      x: x + Math.cos(a) * rr,
      y: y + Math.sin(a) * rr,
      z: (rnd() - 0.5) * 0.6,
      color: C.white, color2: color,
      size: 0.55 + rnd() * 0.5, life: 0.1 + rnd() * 0.1, drag: 9,
      kind: PKind.Electric,
    });
  }
}

/** Dash streak behind the player. */
export function dashStreak(ctx: FxContext, x: number, y: number, color = C.ion): void {
  const rnd = r(ctx);
  ctx.ps.burst(10, {
    x, y, z: 0,
    speed: 5, speedJitter: 1.0, shape: 'cone', dirDeg: 90, spread: 70,
    color, color2: C.white,
    size: 0.22, sizeJitter: 0.7, life: 0.24, lifeJitter: 0.5,
    drag: 6, kind: PKind.Spark, rnd,
  });
  ctx.ps.emit({ x, y, z: 0, color: C.white, color2: color, size: 1.6, life: 0.16, drag: 6, kind: PKind.Flash });
}

/** The player dying: a slow, heavy, multi-stage detonation. */
export function playerDeath(ctx: FxContext, x: number, y: number): void {
  const rnd = r(ctx);
  ctx.ps.emit({ x, y, z: 0, color: C.white, color2: C.danger, size: 4, life: 0.35, drag: 3, kind: PKind.Flash });
  for (let i = 0; i < 5; i++) {
    const a = rnd() * Math.PI * 2;
    const d = rnd() * 0.9;
    explode(
      { ...ctx, rnd },
      { x: x + Math.cos(a) * d, y: y + Math.sin(a) * d, scale: 1.1, color: C.fire1, ring: i === 0 },
    );
  }
  ctx.ps.burst(60, {
    x, y, z: 0,
    speed: 8, speedJitter: 1, shape: 'sphere',
    color: C.ion, color2: C.danger,
    size: 0.3, sizeJitter: 0.8, life: 1.6, lifeJitter: 0.7,
    drag: 1.6, gravity: -3, kind: PKind.Spark, rnd,
  });
}

/** Ambient dust drifting through the playfield. */
export function ambientDust(
  ctx: FxContext,
  x: number, y: number,
  speed: number,
  color: THREE.ColorRepresentation,
): void {
  ctx.ps.emit({
    x, y, z: -2 + Math.random() * 5,
    vy: -speed,
    color, color2: color,
    size: 0.06 + Math.random() * 0.1, life: 6 + Math.random() * 3,
    drag: 0.02, kind: PKind.Ion,
  });
}

export { C as FxColors };
