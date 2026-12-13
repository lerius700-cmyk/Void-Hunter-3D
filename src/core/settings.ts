/**
 * VOID HUNTER 3D — global tunables.
 *
 * Direct port of `src/core/settings.py` (v1.2.5 / BLOQUE 71). Every constant
 * below keeps the *original pixel value* and exposes it in world units through
 * `px()`, so balance carried over from the pygame build stays intact while the
 * renderer works in a 20 x 30 unit world.
 *
 * World layout
 *   +Y = up (toward the top of the screen, where enemies come from)
 *   -Y = down (the direction of play)
 *   +Z = toward the camera
 * The camera sits on +Z looking down -Z with a slight downward tilt, which
 * keeps the playfield readable while still giving ships real silhouette.
 */

// ---------------------------------------------------------------------------
// World scale
// ---------------------------------------------------------------------------

/** Playfield is PORTRAIT: 20 units wide, 30 units tall. */
export const PLAY_HALF_W = 10;
export const PLAY_HALF_H = 15;
export const PLAY_W = PLAY_HALF_W * 2;
export const PLAY_H = PLAY_HALF_H * 2;

/** Original internal playfield was 320 x 480 px. */
const REF_H = 480;

/** One original pixel expressed in world units. */
export const PX = PLAY_H / REF_H; // 0.0625

/** Convert an original pixel-space value to world units. */
export function px(v: number): number {
  return v * PX;
}

/** Convert a world-unit value back to original pixels (for HUD parity). */
export function unpx(v: number): number {
  return v / PX;
}

/** Depth layers. Negative Z is "behind the play plane". */
export const Z = {
  nebulaFar: -34,
  nebulaMid: -26,
  nebulaNear: -18,
  starfield: -12,
  backdrop: -6,
  /** Enemies sit slightly behind the player so the ship reads on top. */
  enemy: -1.6,
  player: 0,
  foreground: 2.4,
  vfx: 1.2,
} as const;

// ---------------------------------------------------------------------------
// Entity scale
// ---------------------------------------------------------------------------

/**
 * Global visual+collision scale for every hull.
 *
 * The procedural hulls are authored at "unit" size; at 1.0 the player reads
 * too small against a 30-unit-tall playfield, so everything is scaled together
 * — visuals AND hitboxes — to keep collision honest.
 */
export const ENTITY_SCALE = 1.32;

// ---------------------------------------------------------------------------
// Frame timing
// ---------------------------------------------------------------------------

export const FPS_TARGET = 120;
export const FIXED_DT = 1 / FPS_TARGET;
export const DT_CLAMP = 1 / 30;

// ---------------------------------------------------------------------------
// Player
// ---------------------------------------------------------------------------

export const PLAYER_LIVES = 3;
export const PLAYER_CONTINUES = 1;
export const PLAYER_BOMBS = 3;
export const PLAYER_BOMBS_MAX = 4;
export const PLAYER_HP = 30;
export const PLAYER_HP_MAX = 30;
export const PLAYER_HP_SEGMENTS = 10;

export const PLAYER_SPEED = px(165);
export const PLAYER_FIRE_COOLDOWN_S = 0.1;
export const PLAYER_DASH_SPEED = px(480);
export const PLAYER_DASH_DURATION_S = 0.18;
export const PLAYER_DASH_IFRAMES = 22;

export const PLAYER_DASH_HEAT_MAX = 100;
export const PLAYER_DASH_HEAT_COST = 10;
export const PLAYER_PROPULSION_SPEED_MULT = 2;
export const PLAYER_PROPULSION_HEAT_PER_S = 30;
export const PLAYER_DASH_HEAT_RESUME_THRESHOLD = 25;
export const PLAYER_CLICK_VS_HOLD_THRESHOLD_S = 0.28;

export const PLAYER_PROPULSION_TRAIL_INTERVAL_S = 0.025;
export const PLAYER_PROPULSION_WAKE_DELAY_S = 1.0;
export const PLAYER_PROPULSION_WAKE_LIFE_S = 0.8;
export const PLAYER_PROPULSION_WAKE_INTERVAL_S = 0.04;

export const PLAYER_INVULN_FRAMES = 60;
export const PLAYER_DEATH_DURATION_S = 1.2;
export const PLAYER_RESPAWN_INVULN_S = 1.0;

/**
 * Inside this radius the pointer stops steering the nose and the aim is held.
 * Without it, sub-pixel jitter from a cursor parked over the hull spins the
 * ship and sprays shots in random directions.
 */
export const PLAYER_AIM_DEADZONE = px(14);

/** How far the ship may roll when banking. Drives the "weight" of the model. */
export const PLAYER_BANK_MAX_DEG = 34;
export const PLAYER_PITCH_MAX_DEG = 20;

/**
 * Bank is a lean layered ON TOP of the aim, faded out as the nose swings away
 * from straight up: 1.0 while aiming up, down to this floor at the horizontal.
 * A ship strafing hard to the right must never have its nose yanked off the
 * cursor by its own bank.
 */
export const PLAYER_BANK_LEAN_MIN = 0.3;

/** Plasma muzzle speed in world units per second. */
export const PLAYER_BULLET_SPEED = 50;

/** How far ahead of the hull centre each shot spawns, along the aim. */
export const PLAYER_MUZZLE_OFFSET = 0.8;

// Gold rings (Star Fox)
export const GOLD_RING_HEAL = 2;
export const GOLD_RING_DROP_CHANCE = 0.08;
export const GOLD_RING_DURATION_S = 6.0;

// ---------------------------------------------------------------------------
// Tron light trail
// ---------------------------------------------------------------------------

export const TRON_TRAIL_DAMAGE_MULT = 3;
export const TRON_TRAIL_MAX_AGE_S = 2.5;
export const TRON_TRAIL_SPAWN_INTERVAL_S = 0.018;
export const TRON_TRAIL_MAX_POINTS = 240;
export const TRON_TRAIL_THICKNESS = px(4);
export const TRON_TRAIL_HIT_COOLDOWN_S = 0.15;

// ---------------------------------------------------------------------------
// Weapons
// ---------------------------------------------------------------------------

export const LASER_MAX_RANGE = px(560);
export const LASER_TICK_S = 0.05;
export const LASER_DAMAGE_PER_TICK = 4;
export const LASER_HIT_RADIUS = px(6);
export const LASER_SPARK_RATE_S = 0.025;
export const LASER_FADE_S = 0.18;

export const MISSILE_SPEED = px(280);
export const MISSILE_ACCEL = 1200;
export const MISSILE_TURN_RATE_DEG_S = 360;
export const MISSILE_LIFE_S = 3;
export const MISSILE_EXPLOSION_RADIUS = px(300);
export const MISSILE_EXPLOSION_DAMAGE = 200;
export const MISSILE_TRAIL_RATE_S = 0.02;

// ---------------------------------------------------------------------------
// Bullets
// ---------------------------------------------------------------------------

export const BULLET_SPEED = px(600);
export const ENEMY_BULLET_SPEED = px(220);
export const BOSS_BULLET_SPEED = px(190);
export const BULLET_DAMAGE = 1;

// ---------------------------------------------------------------------------
// Camera — framing
// ---------------------------------------------------------------------------

/**
 * Dolly distance on +Z, and the vertical FOV.
 *
 * The visible height at the play plane is `2 * CAMERA_DISTANCE * tan(FOV/2)`,
 * so 60 @ 42° frames ~46 units: the whole 30-unit playfield plus ~8 units of
 * void above and below for lead time on enemy formations.
 *
 * Smaller numbers frame tighter (more "in the action"), larger ones frame
 * wider at the cost of a tinier player. Original games were authored from a
 * default of 34 — that is the divisor BACKDROP_AUTHORED_AT uses for its
 * coverage scale below, so it does NOT need to change when this changes.
 */
export const CAMERA_DISTANCE = 60;
export const CAMERA_FOV = 42;

/**
 * Backdrop coverage multiplier. The nebula sheets and the star spread are
 * authored in world units, so they only cover the frame at ONE dolly distance.
 * Deriving the factor from the distance keeps the void filling the screen when
 * the camera moves instead of shrinking and exposing its own edges.
 */
const BACKDROP_AUTHORED_AT = 34;
export const BACKDROP_COVERAGE = CAMERA_DISTANCE / BACKDROP_AUTHORED_AT;

// ---------------------------------------------------------------------------
// Camera — Eiserloh trauma^2 model (do not touch the formula)
// ---------------------------------------------------------------------------

export const TRAUMA = {
  killScout: 0.08,
  killCruiser: 0.1,
  killHeavy: 0.2,
  killKamikazeAir: 0.15,
  killKamikazeContact: 0.25,
  killDrone: 0.05,
  killSniper: 0.18,
  killTurret: 0.15,
  killCarrier: 0.3,
  hit: 0.35,
  bossPhase: 0.5,
  bossDeath: 0.6,
  bomb: 0.2,
  decay: 0.88,
  /** Max positional offset in world units (8px in the original). */
  maxOffset: px(8),
  /** Max rotational shake in degrees. */
  maxAngle: 1.4,
  maxRoll: 2.2,
} as const;

// ---------------------------------------------------------------------------
// Hitstop (in seconds at 120 FPS reference)
// ---------------------------------------------------------------------------

const f = (frames: number) => frames * FIXED_DT;

export const HITSTOP = {
  scout: f(3),
  cruiser: f(4),
  heavy: f(6),
  boss: f(2),
  bossPhase: f(6),
  bossDeath: f(12),
  bomb: f(8),
  playerDeath: f(10),
  perfectDash: f(4),
  multMax: f(3),
} as const;

// ---------------------------------------------------------------------------
// Slow-mo
// ---------------------------------------------------------------------------

export const SLOWMO = {
  chargedFactor: 0.95,
  chargedFrames: 4,
  perfectDashFactor: 0.3,
  perfectDashFrames: 30,
  bombFactor: 0.5,
  bombFrames: 8,
  bossPhaseFactor: 0.7,
  bossPhaseFrames: 12,
  bossDeathFactor: 0.4,
  bossDeathFrames: 24,
  multMaxFactor: 0.85,
  multMaxFrames: 12,
  finisherFactor: 0.5,
  finisherFrames: 12,
} as const;

// ---------------------------------------------------------------------------
// Waves
// ---------------------------------------------------------------------------

export const WAVE = {
  killTarget: 20,
  timeLimitS: 30,
  maxDurationS: 8,
  maxEnemiesOnScreen: 24,
  spawnCadenceMinS: 0.8,
  spawnCadenceMaxS: 1.5,
  respiteMinS: 4,
  respiteMaxS: 6,
  subBossTriggerKills: 40,
  subBossTriggerAfterWave: 1,
  /** The original runs GOLIATH at 3:40 of the 5:30 song. */
  bossPerfectTriggerS: 220,
  bossSafetyTriggerS: 220,
  bossMinTriggerS: 45,
  formationSpacingMin: px(24),
  formationSpacingMax: px(32),
  patternSpeedMin: px(30),
  patternSpeedMax: px(60),
} as const;

// ---------------------------------------------------------------------------
// Scoring
// ---------------------------------------------------------------------------

export const SCORE = {
  scout: 50,
  cruiser: 150,
  heavy: 400,
  kamikaze: 200,
  kamikazeAir: 500,
  drone: 80,
  miniDrone: 50,
  sniper: 300,
  turret: 250,
  carrier: 800,
  mineAsteroid: 120,
  goliath: 5000,
  hydra: 8000,
  phantom: 12000,
  nemesis: 20000,
  waveClear: 5000,
  actClear: 25000,
} as const;

export const MULTIPLIER_MAX = 16;
export const MULTIPLIER_DECAY_S = 1.5;
export const STREAK_BONUS_WINDOW_S = 3.0;
export const STREAK_BONUS_CAP = 2.0;

// ---------------------------------------------------------------------------
// Bosses
// ---------------------------------------------------------------------------

export const BOSS_TRIGGER_S = WAVE.bossSafetyTriggerS;
export const LEVEL1_TOTAL_SHIPS = 380;
export const PERFECT_RUN_BONUS = 15;

// ---------------------------------------------------------------------------
// Feedback
// ---------------------------------------------------------------------------

export const HIT_FLASH_DURATION_S = 0.15;
export const HIT_FLASH_OPACITY = 0.7;
