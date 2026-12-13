/**
 * VOID HUNTER 3D — simulation world.
 *
 * ALL game rules live here as plain data (no three.js objects in the state
 * structs); the renderer reads that state and draws it. That boundary is what
 * lets the same simulation run headless for testing and keeps the render layer
 * replaceable.
 *
 * Contents:
 *   - Player: movement (mouse spring / keyboard), DASH vs PROPULSION with a
 *     shared heat bar, 3 weapon tiers, laser, homing missile, bomb.
 *   - Enemies: formation-driven, 10 archetypes, the MINE_ASTEROID open cycle.
 *   - Bullets: pooled player/enemy/boss projectiles.
 *   - Waves: chained formation encounters, then the boss gate.
 *   - Bosses: GOLIATH / HYDRA / PHANTOM / NEMESIS with phase thresholds and
 *     per-boss attack patterns.
 *   - Feel: hitstop, slow-motion, trauma, score multiplier, combo.
 */
import * as THREE from 'three';
import {
  PLAYER_HP,
  PLAYER_HP_MAX,
  PLAYER_LIVES,
  PLAYER_BOMBS,
  PLAYER_SPEED,
  PLAYER_FIRE_COOLDOWN_S,
  PLAYER_DASH_SPEED,
  PLAYER_DASH_DURATION_S,
  PLAYER_DASH_HEAT_MAX,
  PLAYER_DASH_HEAT_COST,
  PLAYER_PROPULSION_HEAT_PER_S,
  PLAYER_PROPULSION_SPEED_MULT,
  PLAYER_DASH_HEAT_RESUME_THRESHOLD,
  PLAYER_INVULN_FRAMES,
  PLAYER_DEATH_DURATION_S,
  PLAYER_RESPAWN_INVULN_S,
  PLAYER_BANK_MAX_DEG,
  PLAYER_PITCH_MAX_DEG,
  PLAYER_AIM_DEADZONE,
  PLAYER_BULLET_SPEED,
  PLAYER_MUZZLE_OFFSET,
  PLAY_HALF_W,
  PLAY_HALF_H,
  Z,
  ENTITY_SCALE,
  BULLET_DAMAGE,
  LASER_MAX_RANGE,
  LASER_DAMAGE_PER_TICK,
  LASER_HIT_RADIUS,
  LASER_SPARK_RATE_S,
  MISSILE_SPEED,
  MISSILE_LIFE_S,
  MISSILE_EXPLOSION_RADIUS,
  MISSILE_EXPLOSION_DAMAGE,
  MISSILE_TURN_RATE_DEG_S,
  HITSTOP,
  SLOWMO,
  TRAUMA,
  WAVE,
  SCORE,
  PERFECT_RUN_BONUS,
  MULTIPLIER_MAX,
  MULTIPLIER_DECAY_S,
  STREAK_BONUS_WINDOW_S,
} from '../core/settings';
import type { RGB } from '../core/palette';
import { Rng } from '../core/rng';
import {
  BOSS_CONFIGS,
  BOSS_ORDER,
  ENEMY_CONFIGS,
  type BossId,
  type EnemyConfig,
  type EnemyKind,
  type GamePhase,
  type PowerupKind,
  type RunStats,
  type WeaponTier,
} from './types';
import { createFormation, type Formation } from './formations';
import { wrapDeg } from './paths';
import type { FormationPattern } from './types';

// ---------------------------------------------------------------------------
// Events — the sim talks to audio / HUD / renderer through this queue
// ---------------------------------------------------------------------------

export type SimEvent =
  | { t: 'shoot'; tier: WeaponTier }
  | { t: 'laserStart' }
  | { t: 'laserStop' }
  | { t: 'impact'; x: number; y: number; color?: RGB }
  | { t: 'enemyHit'; x: number; y: number; color?: RGB }
  | { t: 'enemyKilled'; x: number; y: number; kind: EnemyKind; score: number; color?: RGB }
  | { t: 'explode'; x: number; y: number; scale: number; color?: RGB; big?: boolean }
  | { t: 'playerHit'; x: number; y: number }
  | { t: 'playerDeath'; x: number; y: number }
  | { t: 'powerup'; x: number; y: number; kind: PowerupKind }
  | { t: 'dash'; x: number; y: number }
  | { t: 'overheat' }
  | { t: 'bomb'; x: number; y: number }
  | { t: 'missile'; x: number; y: number }
  | { t: 'waveClear'; index: number }
  | { t: 'bossWarn'; id: BossId }
  | { t: 'bossPhase'; id: BossId; phase: number }
  | { t: 'bossDeath'; id: BossId }
  | { t: 'chargeL2' }
  | { t: 'chargeL3' }
  | { t: 'multMax' }
  | { t: 'perfect' }
  | { t: 'victory' }
  | { t: 'gameOver' }
  | { t: 'escaped' };

// ---------------------------------------------------------------------------
// Pooled data
// ---------------------------------------------------------------------------

export interface Bullet {
  active: boolean;
  friendly: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  damage: number;
  radius: number;
  life: number;
  /**
   * 0 = bolt, 1 = orb, 2 = heavy, 3 = spiral, 4 = homing missile.
   * Style 4 is the PLAYER's missile (the `M` key): it homes on purpose, so it
   * is the one bullet that keeps re-aiming itself.
   */
  style: number;
  color: THREE.Color;
  /** Homing / wave modifiers. */
  target: number;
  baseX: number;
  age: number;
  phase: number;
  spin: number;
  /** Enemy bullets can curve. */
  waveAmp: number;
  waveFreq: number;
  /** Damage already dealt by the laser this tick window, per enemy index. */
  pierce: number;
}

export interface Enemy {
  active: boolean;
  alive: boolean;
  kind: EnemyKind;
  cfg: EnemyConfig;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  hp: number;
  maxHp: number;
  radius: number;
  scale: number;
  rotation: number;
  rotationVel: number;
  fireCd: number;
  /** Seconds since spawn. */
  age: number;
  /** MINE_ASTEROID open cycle, 0..3. */
  mineState: number;
  mineTimer: number;
  /** Index into the wave's formation, -1 for free movers. */
  slot: number;
  escaped: boolean;
  flashT: number;
  color: THREE.Color;
  color2: THREE.Color;
}

export interface Powerup {
  active: boolean;
  kind: PowerupKind;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  life: number;
  age: number;
  rotation: number;
  color: THREE.Color;
}

export interface Boss {
  active: boolean;
  id: BossId;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  phase: number;
  maxPhase: number;
  radius: number;
  scale: number;
  moveT: number;
  fireCd: number;
  /** Entrance progress, 0..1. */
  entrance: number;
  dying: boolean;
  deathT: number;
  attack: number;
  angle: number;
  angleVel: number;
  /** Death spin. */
  rotationSpin: number;
  /** Arena multiplier for the final phase. */
  arenaShrink: number;
  color: THREE.Color;
  color2: THREE.Color;
  color3: THREE.Color;
}

// ---------------------------------------------------------------------------
// Player state
// ---------------------------------------------------------------------------

export interface PlayerState {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  hp: number;
  lives: number;
  bombs: number;
  tier: WeaponTier;
  heat: number;
  dashLocked: boolean;
  dashing: boolean;
  dashT: number;
  boosting: boolean;
  invuln: number;
  fireCd: number;
  laserActive: boolean;
  laserT: number;
  laserSparkCd: number;
  laserHitCd: Map<number, number>;
  dead: boolean;
  deathT: number;
  respawnT: number;
  bank: number;
  pitch: number;
  /**
   * Aim angle in DEGREES: the Z rotation that points the nose-up hull at the
   * pointer. 0 is straight up, -90 is to the right. Derived from the pointer
   * every frame and snapped to it, with no smoothing. `aimX`/`aimY` are the
   * same direction as a unit vector, so the weapons can fire along it without
   * any trig of their own.
   */
  aimDeg: number;
  aimX: number;
  aimY: number;
  /**
   * Flip-flop for twin-cannon fire: 0 = left cannon this tick, 1 = right.
   * Determines which cannon the NEXT `firePlasma` shot spawns from.
   */
  cannonToggle: number;
  squash: number;
  missileCd: number;
  ringCount: number;
}

const _tmp = new THREE.Vector3();

function newPlayer(): PlayerState {
  return {
    x: 0,
    y: -9,
    z: Z.player,
    vx: 0,
    vy: 0,
    hp: PLAYER_HP,
    lives: PLAYER_LIVES,
    bombs: PLAYER_BOMBS,
    tier: 1,
    heat: 0,
    dashLocked: false,
    dashing: false,
    dashT: 0,
    boosting: false,
    invuln: 0,
    fireCd: 0,
    laserActive: false,
    laserT: 0,
    laserSparkCd: 0,
    laserHitCd: new Map(),
    dead: false,
    deathT: 0,
    respawnT: 0,
    bank: 0,
    pitch: 0,
    aimDeg: 0,
    aimX: 0,
    aimY: 1,
    cannonToggle: 0,
    squash: 0,
    missileCd: 0,
    ringCount: 0,
  };
}

// ---------------------------------------------------------------------------
// Orientation
// ---------------------------------------------------------------------------

/**
 * The mesh rotation that points a nose-up hull along a heading.
 *
 * Every hull is authored nose-up (+Y, see `Hulls.ts`), so `rotation.z === 0`
 * already aims at the incoming fire and the rotation that swings +Y onto the
 * travel direction is `heading - 90°`. Feeding a heading straight into
 * `rotation.z` instead — which is what the formation path used to do — points
 * the ship 90° off its own travel, so a formation descending vertically read as
 * flying sideways with its tail to the player.
 */
function headingToRotation(headingRad: number): number {
  return headingRad - Math.PI / 2;
}

/** The same rotation for a ship travelling straight down the screen. */
const FACING_DOWN = headingToRotation(-Math.PI / 2);

// ---------------------------------------------------------------------------
// Wave plan
// ---------------------------------------------------------------------------

interface WaveDef {
  archetype: EnemyKind;
  count: number;
  pattern: FormationPattern;
}

/** Level 1 chain: difficulty ramps and every formation pattern gets used. */
function level1Waves(): WaveDef[] {
  return [
    { archetype: 'scout', count: 6, pattern: 'v_formation' },
    { archetype: 'scout', count: 8, pattern: 'sine_sweep' },
    { archetype: 'cruiser', count: 6, pattern: 'bezier_sweep' },
    { archetype: 'scout', count: 10, pattern: 'lissajous_cloud' },
    { archetype: 'drone', count: 10, pattern: 'dice_grid' },
    { archetype: 'cruiser', count: 8, pattern: 'pincer_cross' },
    { archetype: 'sniper', count: 6, pattern: 'oscillating_butterfly' },
    { archetype: 'heavy', count: 4, pattern: 'v_formation' },
    { archetype: 'kamikaze', count: 8, pattern: 'sine_sweep' },
    { archetype: 'turret', count: 5, pattern: 'lissajous_cloud' },
    { archetype: 'cruiser', count: 8, pattern: 'bezier_sweep' },
    { archetype: 'mine_asteroid', count: 4, pattern: 'dice_grid' },
    { archetype: 'heavy', count: 6, pattern: 'v_formation' },
    { archetype: 'sniper', count: 8, pattern: 'pincer_cross' },
    { archetype: 'kamikaze', count: 10, pattern: 'oscillating_butterfly' },
    { archetype: 'carrier', count: 2, pattern: 'sine_sweep' },
    { archetype: 'heavy', count: 8, pattern: 'lissajous_cloud' },
    { archetype: 'cruiser', count: 10, pattern: 'bezier_sweep' },
  ];
}

const TOTAL_SHIPS = level1Waves().reduce((a, w) => a + w.count, 0);

// ---------------------------------------------------------------------------
// World
// ---------------------------------------------------------------------------

export interface WorldHooks {
  /** Player input, sampled by the world each update. */
  input: {
    /** World-space move target from the pointer, or null for keyboard play. */
    moveTarget: THREE.Vector3 | null;
    /**
     * World-space pointer position, independent of how the ship is being
     * steered: the nose and every shot follow this. Null when there is no
     * usable pointer, in which case the aim holds its last heading.
     */
    aimPoint: THREE.Vector3 | null;
    axis: { x: number; y: number };
    firing: boolean;
    /** Auto-fire while the pointer is held over the playfield. */
    autoFire: boolean;
    laserHeld: boolean;
    /** True for one frame on a Shift tap. */
    dash: boolean;
    /** True while Shift is held past the click-vs-hold threshold. */
    propulsion: boolean;
    bomb: boolean;
    missile: boolean;
  };
}

export class World {
  readonly events: SimEvent[] = [];
  readonly player: PlayerState = newPlayer();
  readonly bullets: Bullet[] = [];
  readonly enemies: Enemy[] = [];
  readonly powerups: Powerup[] = [];
  readonly boss: Boss;

  phase: GamePhase = 'TITLE';
  stats: RunStats = freshStats(0);
  themeIndex = 0;

  rng: Rng;

  // Feel
  trauma = 0;
  hitstop = 0;
  slowmo = 0;
  slowmoFactor = 1;
  flashT = 0;

  // Wave state
  private waveDefs = level1Waves();
  private waveIndex = 0;
  private waveTimer = 0;
  private waveState: 'intro' | 'active' | 'respite' | 'bossWarn' | 'bossFight' | 'clear' = 'intro';
  private waveRespite = 0;
  private formation: Formation | null = null;
  private spawnQueue: { kind: EnemyKind; slot: number }[] = [];
  private spawnCd = 0;
  private bossIndex = 0;
  private levelTime = 0;
  private perfectPossible = true;

  // Scoring
  private mult = 1;
  private multDecay = 0;
  private combo = 0;
  private comboT = 0;
  private maxMult = 1;
  private hitsThisShot = 0;

  // Player cooldowns
  private bombCd = 0;

  private capacity = {
    bullets: 700,
    enemies: 40,
    powerups: 24,
  };

  constructor(seed: number) {
    this.rng = new Rng(seed);
    this.stats = freshStats(seed);

    for (let i = 0; i < this.capacity.bullets; i++) {
      this.bullets.push({
        active: false, friendly: false, x: 0, y: 0, z: 0, vx: 0, vy: 0,
        damage: 0, radius: 0.15, life: 0, style: 0,
        color: new THREE.Color(1, 1, 1), target: -1, baseX: 0, age: 0,
        phase: 0, spin: 0, waveAmp: 0, waveFreq: 0, pierce: 0,
      });
    }
    for (let i = 0; i < this.capacity.enemies; i++) {
      this.enemies.push(makeEnemy());
    }
    for (let i = 0; i < this.capacity.powerups; i++) {
      this.powerups.push({
        active: false, kind: 'weapon', x: 0, y: 0, z: 0, vx: 0, vy: 0,
        life: 0, age: 0, rotation: 0, color: new THREE.Color(1, 1, 1),
      });
    }
    const b = BOSS_CONFIGS[BOSS_ORDER[0]];
    this.boss = {
      active: false, id: 'GOLIATH', x: 0, y: b.anchorY, hp: b.hp, maxHp: b.hp,
      phase: 1, maxPhase: b.phaseThresholds.length + 1, radius: b.radius,
      scale: b.scale, moveT: 0, fireCd: 0, entrance: 0, dying: false, deathT: 0,
      attack: 0, angle: 0, angleVel: 0, rotationSpin: 0, arenaShrink: 0,
      color: new THREE.Color(...c3(b.colors[0])),
      color2: new THREE.Color(...c3(b.colors[1])),
      color3: new THREE.Color(...c3(b.colors[2])),
    };

    void TOTAL_SHIPS;
  }

  // -------------------------------------------------------------------------
  // Lifecycle
  // -------------------------------------------------------------------------

  startRun(seed: number): void {
    this.rng = new Rng(seed);
    this.stats = freshStats(seed);
    Object.assign(this.player, newPlayer());
    this.clearAll();
    this.waveDefs = level1Waves();
    this.waveIndex = 0;
    this.waveTimer = 0;
    this.waveState = 'intro';
    this.waveRespite = 0.8;
    this.bossIndex = 0;
    this.levelTime = 0;
    this.perfectPossible = true;
    this.mult = 1;
    this.multDecay = 0;
    this.combo = 0;
    this.comboT = 0;
    this.maxMult = 1;
    this.hitsThisShot = 0;
    this.phase = 'BRIEFING';
  }

  beginPlay(): void {
    this.phase = 'PLAYING';
  }

  clearAll(): void {
    for (const b of this.bullets) b.active = false;
    for (const e of this.enemies) e.active = false;
    for (const p of this.powerups) p.active = false;
    this.boss.active = false;
    this.boss.dying = false;
    this.formation = null;
    this.spawnQueue.length = 0;
    this.hitstop = 0;
    this.slowmo = 0;
    this.trauma = 0;
  }

  // -------------------------------------------------------------------------
  // Main update
  // -------------------------------------------------------------------------

  update(dtRaw: number, hooks: WorldHooks): number {
    // Hitstop freezes simulation but not the clock that decays it.
    if (this.hitstop > 0) {
      this.hitstop -= dtRaw;
      return 0;
    }

    // Slow-motion.
    if (this.slowmo > 0) {
      this.slowmo -= dtRaw;
      this.slowmoFactor += (1 - this.slowmoFactor) * Math.min(1, dtRaw * 8);
    } else {
      this.slowmoFactor += (1 - this.slowmoFactor) * Math.min(1, dtRaw * 6);
      if (this.slowmoFactor > 0.995) this.slowmoFactor = 1;
    }

    const dt = dtRaw * this.slowmoFactor;
    this.levelTime += dt;
    this.stats.elapsedS += dt;
    this.flashT = Math.max(0, this.flashT - dtRaw);

    // Trauma decay (mirrors the camera rig).
    this.trauma *= Math.pow(TRAUMA.decay, dtRaw * 60);
    if (this.trauma < 0.0005) this.trauma = 0;

    switch (this.phase) {
      case 'PLAYING':
        this.updatePlayer(dt, dtRaw, hooks);
        this.updateWaves(dt);
        this.updateEnemies(dt);
        this.updateBoss(dt);
        break;
      case 'PLAYER_DEATH':
        this.updateEnemies(dt);
        this.updateBoss(dt);
        this.updatePlayerDeath(dt, dtRaw, hooks);
        break;
      case 'BOSS_INTRO':
        this.updateEnemies(dt);
        this.updateBoss(dt);
        break;
      case 'BOSS_FIGHT':
        this.updatePlayer(dt, dtRaw, hooks);
        this.updateEnemies(dt);
        this.updateBoss(dt);
        break;
      case 'BOSS_DEATH':
        this.updateEnemies(dt);
        this.updateBoss(dt);
        this.updatePlayer(dt, dtRaw, hooks);
        break;
      default:
        break;
    }

    this.updateBullets(dt);
    this.updatePowerups(dt);
    this.updateScoring(dt);
    this.collide();

    return dt;
  }

  // -------------------------------------------------------------------------
  // Player
  // -------------------------------------------------------------------------

  private updatePlayer(dt: number, dtRaw: number, hooks: WorldHooks): void {
    const p = this.player;
    if (p.dead) {
      this.updatePlayerDeath(dt, dtRaw, hooks);
      return;
    }

    // ---- Heat.
    if (p.dashLocked) {
      p.heat = Math.max(0, p.heat - 55 * dt);
      if (p.heat <= PLAYER_DASH_HEAT_RESUME_THRESHOLD) p.dashLocked = false;
    }

    // ---- Dash vs propulsion.
    if (hooks.input.dash && !p.dashLocked) {
      p.dashing = true;
      p.dashT = PLAYER_DASH_DURATION_S;
      p.heat = Math.min(PLAYER_DASH_HEAT_MAX, p.heat + PLAYER_DASH_HEAT_COST);
      if (p.heat >= PLAYER_DASH_HEAT_MAX) {
        p.dashLocked = true;
        this.events.push({ t: 'overheat' });
      }
      this.events.push({ t: 'dash', x: p.x, y: p.y });
    }
    p.boosting = hooks.input.propulsion && !p.dashing && !p.dashLocked;

    if (p.boosting) {
      p.heat = Math.min(PLAYER_DASH_HEAT_MAX, p.heat + PLAYER_PROPULSION_HEAT_PER_S * dt);
      if (p.heat >= PLAYER_DASH_HEAT_MAX) {
        p.dashLocked = true;
        p.boosting = false;
        this.events.push({ t: 'overheat' });
      }
    }

    // ---- Movement.
    let speed = PLAYER_SPEED * (p.dashing ? PLAYER_DASH_SPEED / PLAYER_SPEED : 1);
    if (p.boosting) speed *= PLAYER_PROPULSION_SPEED_MULT;

    const target = hooks.input.moveTarget;
    const axis = hooks.input.axis;

    if (p.dashing) {
      // Dash is a committed burst along the current heading of travel.
      p.dashT -= dt;
      if (p.dashT <= 0) {
        p.dashing = false;
        p.squash = 0;
      }
    }

    if (axis.x !== 0 || axis.y !== 0) {
      p.vx = axis.x * speed;
      p.vy = axis.y * speed;
    } else if (target) {
      // Critically-damped spring toward the cursor — snappy but with weight.
      const dx = target.x - p.x;
      const dy = target.y - p.y;
      const k = 26;
      const c = 2 * Math.sqrt(k) * 0.85;
      p.vx += (dx * k - p.vx * c) * dt;
      p.vy += (dy * k - p.vy * c) * dt;
      const v = Math.hypot(p.vx, p.vy);
      if (v > speed) {
        p.vx = (p.vx / v) * speed;
        p.vy = (p.vy / v) * speed;
      }
    } else {
      p.vx *= Math.pow(0.001, dt);
      p.vy *= Math.pow(0.001, dt);
    }

    p.x += p.vx * dt;
    p.y += p.vy * dt;

    // Clamp to the playfield.
    const mx = PLAY_HALF_W - 1.1;
    if (p.x < -mx) { p.x = -mx; p.vx *= -0.2; }
    if (p.x > mx) { p.x = mx; p.vx *= -0.2; }
    // Bottom clamp extended 2 world units past the playfield edge so the ship
    // can physically reach the bottom of the canvas at the new -0.4 follow.
    // The ship ends up at ~97% of the canvas height — essentially touching
    // the HUD bars. The cyan border stays as the visual "out of bounds" hint
    // for everything above the new clamp.
    const my = PLAY_HALF_H + 2;
    if (p.y < -my) { p.y = -my; p.vy *= -0.2; }
    if (p.y > my) { p.y = my; p.vy *= -0.2; }

    // ---- Orientation: bank into lateral velocity, pitch into vertical.
    const targetBank = THREE.MathUtils.clamp(-p.vx / PLAYER_SPEED, -1, 1) * PLAYER_BANK_MAX_DEG;
    const targetPitch = THREE.MathUtils.clamp(p.vy / PLAYER_SPEED, -1, 1) * PLAYER_PITCH_MAX_DEG;
    p.bank += (targetBank - p.bank) * Math.min(1, dt * 10);
    p.pitch += (targetPitch - p.pitch) * Math.min(1, dt * 10);

    // ---- Aim: the nose tracks the pointer, and every shot leaves along it.
    //
    // The hulls are authored nose-up (+Y, see Hulls.ts), so a Z rotation of 0
    // already points at the incoming fire and the rotation that aims the nose
    // at an offset (dx, dy) is `atan2(-dx, dy)`. Stored in DEGREES so the
    // renderer can hand it to the mesh directly.
    const aimPoint = hooks.input.aimPoint;
    if (aimPoint) {
      const dx = aimPoint.x - p.x;
      const dy = aimPoint.y - p.y;
      // Inside the deadzone the last aim is held, so a cursor resting on the
      // hull does not make the ship twitch.
      if (Math.hypot(dx, dy) > PLAYER_AIM_DEADZONE) {
        // Snap. No interpolation: the nose points at the pointer the instant
        // the pointer moves. The deadzone above is what keeps that stable —
        // without it, a cursor sitting on the hull would spin the ship.
        p.aimDeg = THREE.MathUtils.radToDeg(Math.atan2(-dx, dy));
      }
    }
    // The aim vector is the single source of truth for everything that fires.
    p.aimDeg = wrapDeg(p.aimDeg);
    const aimRad = THREE.MathUtils.degToRad(p.aimDeg);
    p.aimX = -Math.sin(aimRad);
    p.aimY = Math.cos(aimRad);

    p.squash += ((p.dashing ? 0.35 : 0) - p.squash) * Math.min(1, dt * 14);

    // ---- Invulnerability.
    if (p.invuln > 0) p.invuln -= dt;

    // ---- Weapons.
    this.updateWeapons(dt, dtRaw, hooks);

    // ---- Bomb.
    this.bombCd = Math.max(0, this.bombCd - dt);
    if (hooks.input.bomb && p.bombs > 0 && this.bombCd <= 0) {
      p.bombs--;
      this.bombCd = 0.5;
      this.detonateBomb();
      this.events.push({ t: 'bomb', x: p.x, y: p.y });
    }
  }

  private updateWeapons(dt: number, _dtRaw: number, hooks: WorldHooks): void {
    const p = this.player;
    p.fireCd -= dt;
    p.missileCd = Math.max(0, p.missileCd - dt);

    // ---- Laser (hold).
    if (hooks.input.laserHeld) {
      if (!p.laserActive) {
        p.laserActive = true;
        p.laserT = 0;
        this.events.push({ t: 'laserStart' });
      }
      p.laserT += dt;
      this.tickLaser(dt);
    } else if (p.laserActive) {
      p.laserActive = false;
      this.events.push({ t: 'laserStop' });
    }

    // ---- Plasma (auto-fire while the mouse is held, or always on keyboard).
    const wantsFire = hooks.input.firing || hooks.input.autoFire;
    if (wantsFire && p.fireCd <= 0) {
      this.firePlasma();
      p.fireCd = PLAYER_FIRE_COOLDOWN_S;
    }

    if (hooks.input.missile && p.missileCd <= 0 && this.nearestEnemy() >= 0) {
      p.missileCd = 1.2;
      this.fireMissile();
      this.events.push({ t: 'missile', x: p.x, y: p.y });
    }
  }

  private firePlasma(): void {
    const p = this.player;
    // Twin alternating cannons, modelled on the Arwing's signature double-laser.
    // Every bullet spawns at a cannon offset rotated by the aim direction — no
    // fan spread — and the engine alternates which cannon fires each tick. The
    // cannon offset is the wing-root span (±0.4), which also matches the
    // inboard engine position on the arwing, so the laser visually fires
    // "from" the wing root, not from the ship centre.
    //
    // Tier 1 — one cannon, alternating per click: shot from cannon A, next
    // click from cannon B, next from A, etc.
    // Tier 2 — both cannons, alternating per bullet within a single click: the
    // two shots from one click come from different cannons (A then B).
    // Tier 3 — both cannons, alternating per bullet within a single click: A,
    // B, A — three shots per click, odd one in the centre for symmetry.
    //
    // `cannonToggle` flips after every spawn. The cannon offset is along the
    // ship's local X axis (`±0.4, 0`) rotated by the aim direction; bullets
    // travel along the aim vector from their spawn point.
    const ca = p.aimY;        // cos(aim angle) — local +Y rotated to world aim Y
    const sa = -p.aimX;       // -sin(aim angle)
    const ox = 0.34;          // half the cannon span — matches the arwing's
                               // inboard engine positions in Hulls.ts
    const cannonOffsets: [number, number][] = [
      [-ox,  0], // left cannon (local)
      [ ox,  0], // right cannon (local)
    ];

    type Shot = { ox: number; oy: number; dmg: number; style: number };
    const shots: Shot[] = [];

    // Decide which cannons fire this tick, in order.
    const useA = p.tier >= 1;                                // tier 1+: cannon A always fires
    const useB = p.tier >= 2;                                // tier 2+: cannon B also fires
    const tripleA = p.tier >= 3;                              // tier 3+: A fires twice (sandwich)
    const order: number[] = [];
    if (useA) order.push(0);                                  // cannon index 0 (left)
    if (useB) order.push(1);                                  // cannon index 1 (right)
    if (tripleA) order.push(0);                               // A again for tier 3

    for (const cannonIdx of order) {
      const [lx, ly] = cannonOffsets[cannonIdx];
      // Rotate local cannon offset by the aim direction.
      const oxW = lx * ca - ly * sa;
      const oyW = lx * sa + ly * ca;
      shots.push({ ox: oxW, oy: oyW, dmg: BULLET_DAMAGE, style: 0 });
    }

    // Alternate the toggle for the next click.
    p.cannonToggle = (p.cannonToggle + order.length) & 1;

    for (const sh of shots) {
      const b = this.spawnBullet();
      if (!b) break;
      b.friendly = true;
      b.x = p.x + sh.ox + p.aimX * PLAYER_MUZZLE_OFFSET;
      b.y = p.y + sh.oy + p.aimY * PLAYER_MUZZLE_OFFSET;
      b.z = p.z;
      b.vx = p.aimX * PLAYER_BULLET_SPEED;
      b.vy = p.aimY * PLAYER_BULLET_SPEED;
      b.damage = sh.dmg;
      b.radius = 0.22;
      b.life = 1.6;
      b.style = sh.style;
      b.color.setRGB(0.7, 1.0, 1.0);
    }
    this.hitsThisShot = 0;
    this.stats.shotsFired += shots.length;
    this.events.push({ t: 'shoot', tier: p.tier });
  }

  private fireMissile(): void {
    const p = this.player;
    const b = this.spawnBullet();
    if (!b) return;
    b.friendly = true;
    b.x = p.x;
    b.y = p.y;
    b.z = p.z;
    b.vx = 0;
    b.vy = -MISSILE_SPEED;
    b.damage = 1;
    b.radius = 0.3;
    b.life = MISSILE_LIFE_S;
    b.style = 4;
    b.target = this.nearestEnemy();
    b.color.setRGB(1.0, 0.62, 0.25);
  }

  private tickLaser(dt: number): void {
    const p = this.player;
    const reach = LASER_MAX_RANGE;
    p.laserSparkCd -= dt;
    if (p.laserSparkCd <= 0) {
      p.laserSparkCd = LASER_SPARK_RATE_S;
      this.events.push({
        t: 'impact',
        x: p.x + p.aimX * reach * 0.3,
        y: p.y + p.aimY * reach * 0.3,
      });
    }
    for (const e of this.enemies) {
      if (!e.active || !e.alive) continue;
      if (this.laserHits(e.x, e.y, e.radius)) {
        this.damageEnemy(e, LASER_DAMAGE_PER_TICK, true);
      }
    }
    if (this.boss.active && !this.boss.dying) {
      const b = this.boss;
      if (this.laserHits(b.x, b.y, b.radius)) {
        this.damageBoss(LASER_DAMAGE_PER_TICK, true);
      }
    }
  }

  /**
   * Does the beam reach this point? The beam is a ray leaving the nose along
   * the aim vector, so the test is a projection onto that axis plus the
   * perpendicular miss distance. One-sided on purpose: `along >= 0` keeps the
   * beam from cutting anything behind the muzzle, and a target is hit when its
   * radius REACHES the axis, which is what makes wide enemies easier to track.
   */
  private laserHits(x: number, y: number, radius: number): boolean {
    const p = this.player;
    const dx = x - p.x;
    const dy = y - p.y;
    const along = dx * p.aimX + dy * p.aimY;
    if (along < 0 || along > LASER_MAX_RANGE + radius) return false;
    const across = Math.abs(dx * p.aimY - dy * p.aimX);
    return across < radius + LASER_HIT_RADIUS;
  }

  private updatePlayerDeath(dt: number, _dtRaw: number, _hooks: WorldHooks): void {
    const p = this.player;
    if (!p.dead) return;
    p.deathT += dt;
    p.y -= 2 * dt;
    p.squash += (0.2 - p.squash) * Math.min(1, dt * 6);

    if (p.deathT >= PLAYER_DEATH_DURATION_S) {
      p.lives--;
      if (p.lives < 0) {
        this.phase = 'GAME_OVER';
        this.events.push({ t: 'gameOver' });
      } else {
        p.dead = false;
        p.deathT = 0;
        p.x = 0;
        p.y = -9;
        p.vx = 0;
        p.vy = 0;
        p.hp = PLAYER_HP;
        p.invuln = PLAYER_RESPAWN_INVULN_S;
        p.heat = 0;
        p.dashLocked = false;
        p.dashing = false;
        p.boosting = false;
        this.phase = this.boss.active && !this.boss.dying ? 'BOSS_FIGHT' : 'PLAYING';
      }
    }
  }

  // -------------------------------------------------------------------------
  // Waves
  // -------------------------------------------------------------------------

  private updateWaves(dt: number): void {
    if (this.waveState === 'bossWarn' || this.waveState === 'bossFight' || this.waveState === 'clear') {
      return;
    }

    // ---- Respite between waves.
    if (this.waveState === 'respite') {
      this.waveRespite -= dt;
      if (this.waveRespite <= 0) this.startWave();
      return;
    }

    if (this.waveState === 'intro') {
      this.waveTimer += dt;
      if (this.waveTimer > 0.6) this.startWave();
      return;
    }

    // ---- Active: trickle members out of the formation into the world.
    this.spawnCd -= dt;
    if (this.spawnQueue.length > 0 && this.spawnCd <= 0) {
      this.spawnCd = WAVE.spawnCadenceMinS;
      const next = this.spawnQueue.shift();
      if (next) this.spawnEnemy(next.kind, next.slot);
    }

    // ---- Wave complete when the queue is empty and the field is clear.
    const anyActive = this.enemies.some((e) => e.active);
    if (this.spawnQueue.length === 0 && !anyActive) {
      this.waveState = 'respite';
      this.waveRespite = 1.6;
      this.events.push({ t: 'waveClear', index: this.waveIndex });
      this.stats.score += SCORE.waveClear;
      this.waveIndex++;
      this.formation = null;

      if (this.waveIndex >= this.waveDefs.length) {
        this.beginBoss();
      }
    }

    // ---- Safety valve: never let a wave hang forever.
    this.waveTimer += dt;
    if (this.waveTimer > 26) {
      for (const e of this.enemies) e.active = false;
      this.spawnQueue.length = 0;
      this.waveState = 'respite';
      this.waveRespite = 0.5;
    }
  }

  private startWave(): void {
    const def = this.waveDefs[this.waveIndex];
    if (!def) {
      this.beginBoss();
      return;
    }
    this.waveTimer = 0;
    this.waveState = 'active';

    const cfg = ENEMY_CONFIGS[def.archetype];
    this.formation = createFormation(
      def.pattern,
      def.archetype,
      def.count,
      this.rng,
      { speed: WAVE.patternSpeedMin, entryY: PLAY_HALF_H + 3 },
    );

    this.spawnQueue.length = 0;
    for (let i = 0; i < def.count; i++) this.spawnQueue.push({ kind: def.archetype, slot: i });
    this.spawnCd = 0.15;
    this.spawnCd = Math.min(cfg.fireIntervalS, 0.4);
  }

  private beginBoss(): void {
    this.waveState = 'bossWarn';
    this.formation = null;
    for (const e of this.enemies) e.active = false;

    // Not a single enemy got through: award the PERFECT run bonus.
    if (this.perfectPossible) {
      this.stats.score += PERFECT_RUN_BONUS * 1000;
      this.events.push({ t: 'perfect' });
      this.perfectPossible = false;
    }

    const id = BOSS_ORDER[Math.min(this.bossIndex, BOSS_ORDER.length - 1)];
    const cfg = BOSS_CONFIGS[id];
    const b = this.boss;
    b.id = id;
    b.active = true;
    b.hp = cfg.hp;
    b.maxHp = cfg.hp;
    b.phase = 1;
    b.maxPhase = cfg.phaseThresholds.length + 1;
    b.radius = cfg.radius;
    b.scale = cfg.scale;
    b.x = 0;
    b.y = PLAY_HALF_H + cfg.radius * 2.2;
    b.entrance = 0;
    b.dying = false;
    b.deathT = 0;
    b.fireCd = 1.6;
    b.moveT = 0;
    b.angle = 0;
    b.angleVel = 0.7;
    b.arenaShrink = 0;
    b.color.setRGB(...c3(cfg.colors[0]));
    b.color2.setRGB(...c3(cfg.colors[1]));
    b.color3.setRGB(...c3(cfg.colors[2]));

    this.phase = 'BOSS_INTRO';
    this.events.push({ t: 'bossWarn', id });
  }

  // -------------------------------------------------------------------------
  // Enemies
  // -------------------------------------------------------------------------

  private spawnEnemy(kind: EnemyKind, slot: number): Enemy | null {
    const e = this.enemies.find((x) => !x.active);
    if (!e) return null;
    const cfg = ENEMY_CONFIGS[kind];
    e.active = true;
    e.alive = true;
    e.kind = kind;
    e.cfg = cfg;
    e.x = (this.rng.next() * 2 - 1) * PLAY_HALF_W;
    e.y = PLAY_HALF_H + 2 + this.rng.next() * 3;
    e.z = cfg.z;
    e.vx = 0;
    e.vy = 0;
    e.hp = cfg.hp;
    e.maxHp = cfg.hp;
    e.scale = cfg.scale * ENTITY_SCALE;
    e.radius = cfg.radius * e.scale;
    e.rotation = Math.PI;
    e.rotationVel = 0;
    e.fireCd = cfg.fireIntervalS * (0.4 + this.rng.next() * 0.9);
    e.age = 0;
    e.mineState = kind === 'mine_asteroid' ? 0 : -1;
    e.mineTimer = 0;
    e.slot = slot;
    e.escaped = false;
    e.flashT = 0;
    e.color.setRGB(...c3(cfg.colors[0]));
    e.color2.setRGB(...c3(cfg.colors[2]));
    return e;
  }

  private updateEnemies(dt: number): void {
    const f = this.formation;
    const pPos = _tmp.set(this.player.x, this.player.y, 0);
    if (f && (this.waveState === 'active' || this.waveState === 'intro')) {
      f.update(dt, { x: pPos.x, y: pPos.y });
    }

    for (const e of this.enemies) {
      if (!e.active) continue;
      e.age += dt;
      if (e.flashT > 0) e.flashT -= dt;

      // ---- Formation steering.
      if (f && e.slot >= 0) {
        const s = f.slot(e.slot);
        if (s) {
          e.x = s.pos.x;
          e.y = s.pos.y;
          e.rotation = headingToRotation(THREE.MathUtils.degToRad(s.heading));
          if (s.done) {
            e.escaped = true;
            e.active = false;
            this.registerEscape();
            this.events.push({ t: 'escaped' });
            continue;
          }
        }
      } else if (e.cfg.chaser) {
        // Kamikaze / sub-boss: steer at the player.
        const dx = this.player.x - e.x;
        const dy = this.player.y - e.y;
        const d = Math.hypot(dx, dy) || 1;
        const sp = e.kind === 'kamikaze' ? 9.5 : 6.5;
        e.vx = (dx / d) * sp;
        e.vy = (dy / d) * sp;
        e.x += e.vx * dt;
        e.y += e.vy * dt;
        e.rotation = headingToRotation(Math.atan2(e.vy, e.vx));
      } else {
        e.y -= 3.2 * dt;
        // Straight descent: the nose points down the screen, at the player.
        e.rotation = FACING_DOWN;
      }

      // ---- Spin for turret/drone.
      if (e.kind === 'drone') {
        e.rotation += dt * 2.2;
      } else if (e.kind === 'turret') {
        // Track the player. The heading is atan2(dy, dx) — the original
        // swapped the arguments, which aimed the barrel 90° off the player.
        e.rotation = headingToRotation(
          Math.atan2(this.player.y - e.y, this.player.x - e.x),
        );
      }

      // ---- MINE_ASTEROID open cycle (BLOQUE 65-71).
      if (e.kind === 'mine_asteroid') {
        e.mineTimer += dt;
        if (e.mineState === 0 && e.y <= 8) {
          // opens across the first quarter of the playfield
          e.mineState = 1;
        }
        if (e.mineState > 0) {
          const step = Math.floor((e.y < 6 ? 1 : 0) + e.mineTimer * 3);
          e.mineState = Math.min(3, step + 1);
        }
        if (e.mineState >= 3) {
          e.hp = Math.min(e.maxHp, 3);
          e.mineTimer -= 1;
        }
      }

      // ---- Firing.
      if (e.cfg.fireIntervalS > 0 && e.mineState !== 3 || (e.kind === 'mine_asteroid' && e.mineState === 3)) {
        e.fireCd -= dt;
        if (e.fireCd <= 0) {
          const interval =
            e.kind === 'mine_asteroid' && e.mineState === 3
              ? 1.0
              : e.cfg.fireIntervalS * (0.7 + 0.6 * (e.y / PLAY_HALF_H));
          e.fireCd = interval;
          this.enemyShoot(e);
        }
      }

      // ---- Off-screen.
      if (e.y < -PLAY_HALF_H - 3 || e.x < -PLAY_HALF_W - 5 || e.x > PLAY_HALF_W + 5) {
        e.active = false;
        this.registerEscape();
        this.events.push({ t: 'escaped' });
      }
    }
  }

  private enemyShoot(e: Enemy): void {
    const px = this.player.x - e.x;
    const py = this.player.y - e.y;
    const base = Math.atan2(py, px);

    if (e.kind === 'mine_asteroid' && e.mineState === 3) {
      // ±15° fan.
      for (const off of [-15, 0, 15]) {
        this.spawnEnemyBullet(e.x, e.y, base + THREE.MathUtils.degToRad(off), 2.2, 1, e.color);
      }
      return;
    }

    switch (e.kind) {
      case 'sniper': {
        // Fast aimed shot with a laser-ish trail.
        const b = this.spawnEnemyBullet(e.x, e.y, base, e.cfg.bulletSpeed, 2, e.color);
        if (b) b.style = 0;
        break;
      }
      case 'scout':
      case 'cruiser':
      case 'heavy': {
        for (let i = -1; i <= 1; i++) {
          this.spawnEnemyBullet(e.x, e.y, base + i * 0.18, e.cfg.bulletSpeed, 1, e.color);
        }
        break;
      }
      case 'turret': {
        for (let i = 0; i < 6; i++) {
          const a = base + (i / 6) * Math.PI * 2;
          this.spawnEnemyBullet(e.x, e.y, a, 2.6, 1, e.color);
        }
        break;
      }
      case 'carrier': {
        for (let i = -2; i <= 2; i++) {
          this.spawnEnemyBullet(e.x, e.y, base + i * 0.14, 2.4, 1, e.color);
        }
        break;
      }
      case 'drone': {
        this.spawnEnemyBullet(e.x, e.y, base, 2.2, 1, e.color);
        break;
      }
      default:
        break;
    }
  }

  // -------------------------------------------------------------------------
  // Bullets
  // -------------------------------------------------------------------------

  /**
   * Claim a bullet slot from the pool.
   *
   * The slot is marked active HERE, not by the caller: both the player and the
   * enemy spawn paths used to forget it, which silently produced bullets that
   * were configured but never simulated, never rendered and never collided.
   *
   * The per-shot motion fields are reset here for the same reason. They used to
   * be the enemy path's job alone, so a recycled plasma slot inherited the
   * previous occupant's `age` — and `age` drives the spiral and sine-wave
   * motion, so a stale value silently bent the new shot off its heading.
   */
  spawnBullet(): Bullet | null {
    for (const b of this.bullets) {
      if (!b.active) {
        b.active = true;
        b.age = 0;
        b.phase = 0;
        b.spin = 0;
        b.waveAmp = 0;
        b.waveFreq = 0;
        b.target = -1;
        return b;
      }
    }
    return null;
  }

  private spawnEnemyBullet(
    x: number, y: number, angle: number, speed: number, damage: number, color: THREE.Color,
  ): Bullet | null {
    const b = this.spawnBullet();
    if (!b) return null;
    b.friendly = false;
    b.x = x;
    b.y = y;
    b.z = Z.enemy + 0.4;
    b.vx = Math.cos(angle) * speed;
    b.vy = Math.sin(angle) * speed;
    b.damage = damage;
    b.radius = 0.24;
    b.life = 7;
    b.style = 1;
    b.color.copy(color);
    return b;
  }

  private updateBullets(dt: number): void {
    for (const b of this.bullets) {
      if (!b.active) continue;
      b.age += dt;
      b.life -= dt;
      if (b.life <= 0) {
        b.active = false;
        continue;
      }

      if (b.style === 3) {
        // Spiral: rotate the velocity.
        const a = b.age * b.spin;
        const v = Math.hypot(b.vx, b.vy);
        b.vx = Math.cos(a) * v;
        b.vy = Math.sin(a) * v;
      } else if (b.style === 4) {
        // Homing missile.
        const target = this.enemies.find((e) => e.active && e.alive) ?? null;
        if (target) {
          const want = Math.atan2(target.y - b.y, target.x - b.x);
          const cur = Math.atan2(b.vy, b.vx);
          let d = want - cur;
          while (d > Math.PI) d -= Math.PI * 2;
          while (d < -Math.PI) d += Math.PI * 2;
          const turn = THREE.MathUtils.degToRad(MISSILE_TURN_RATE_DEG_S) * dt;
          const na = cur + THREE.MathUtils.clamp(d, -turn, turn);
          const sp = Math.min(MISSILE_SPEED, Math.hypot(b.vx, b.vy) + 260 * dt);
          b.vx = Math.cos(na) * sp;
          b.vy = Math.sin(na) * sp;
        }
        // Trail handled by the renderer.
      }

      if (b.waveAmp !== 0) {
        b.baseX += b.waveAmp * Math.cos(b.age * b.waveFreq) * dt;
      }

      b.x += b.vx * dt;
      b.y += b.vy * dt;

      if (
        b.y < -PLAY_HALF_H - 3 || b.y > PLAY_HALF_H + 4 ||
        b.x < -PLAY_HALF_W - 4 || b.x > PLAY_HALF_W + 4
      ) {
        b.active = false;
      }
    }
  }

  // -------------------------------------------------------------------------
  // Boss
  // -------------------------------------------------------------------------

  private updateBoss(dt: number): void {
    const b = this.boss;
    if (!b.active) return;
    const cfg = BOSS_CONFIGS[b.id];

    if (b.dying) {
      b.deathT += dt;
      b.y += 1.4 * dt;
      b.rotationSpin = (b.rotationSpin ?? 0) + dt * 3;
      if (b.deathT > 2.2) {
        b.active = false;
        if (this.phase === 'BOSS_DEATH') {
          this.bossIndex++;
          if (this.bossIndex >= BOSS_ORDER.length) {
            this.phase = 'VICTORY';
            this.events.push({ t: 'victory' });
            this.stats.score += SCORE.actClear;
          } else {
            this.beginBoss();
          }
        }
      }
      return;
    }

    // Entrance must advance in EVERY fight state, not only BOSS_INTRO —
    // otherwise a boss that is dropped straight into the fight stays at
    // entrance 0 and the renderer keeps it fully transparent.
    if (b.entrance < 1) {
      b.entrance = Math.min(1, b.entrance + dt * 0.8);
      if (b.entrance >= 1 && this.phase === 'BOSS_INTRO') {
        this.phase = 'BOSS_FIGHT';
      }
    }

    // ---- Movement.
    b.moveT += dt;
    const amp = cfg.speed * 1.4;
    b.x = Math.sin(b.moveT * 0.8) * amp;
    b.y = THREE.MathUtils.lerp(
      b.y,
      cfg.anchorY + Math.sin(b.moveT * 0.53) * 0.9,
      Math.min(1, dt * 2.2),
    );
    b.x = THREE.MathUtils.clamp(b.x, -PLAY_HALF_W + b.radius, PLAY_HALF_W - b.radius);
    b.angle += b.angleVel * dt;
    b.arenaShrink = b.id === 'NEMESIS' && b.phase >= 3 ? (b.phase - 2) * 0.08 : 0;

    // ---- Phase transitions.
    const hp01 = b.hp / b.maxHp;
    const target = cfg.phaseThresholds.filter((t) => hp01 <= t).length + 1;
    if (target > b.phase) {
      b.phase = target;
      b.angleVel = 0.7 + b.phase * 0.35;
      b.hp = Math.max(1, Math.round(b.hp));
      this.addTrauma(TRAUMA.bossPhase);
      this.slowmo = SLOWMO.bossPhaseFrames / 120;
      this.slowmoFactor = SLOWMO.bossPhaseFactor;
      this.hitstop = HITSTOP.bossPhase;
      this.events.push({ t: 'bossPhase', id: b.id, phase: b.phase });
    }

    // ---- Attacks.
    b.fireCd -= dt;
    if (b.fireCd <= 0 && this.phase === 'BOSS_FIGHT') {
      b.fireCd = cfg.attackCooldownS / (1 + (b.phase - 1) * 0.25);
      this.bossAttack(b);
    }
  }

  private bossAttack(b: Boss): void {
    const p = this.player;
    const base = Math.atan2(p.y - b.y, p.x - b.x);
    const col = b.color3;
    const spd = 6 + b.phase * 0.7;

    const fan = (n: number, spread: number, speed: number, style = 1) => {
      for (let i = 0; i < n; i++) {
        const a = base + (i - (n - 1) / 2) * (spread / Math.max(1, n - 1));
        const bul = this.spawnEnemyBullet(b.x, b.y, a, speed, 2, col);
        if (bul) bul.style = style;
      }
    };

    const ring = (n: number, speed: number, spin: number) => {
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + b.angle;
        const bul = this.spawnEnemyBullet(b.x, b.y, a, speed, 2, col);
        if (bul) {
          bul.style = 3;
          bul.spin = spin;
          bul.phase = a;
          bul.vx = Math.cos(a) * speed;
          bul.vy = Math.sin(a) * speed;
        }
      }
    };

    switch (b.id) {
      case 'GOLIATH':
        // Twin pillar cannons sweeping inward.
        for (const sx of [-1, 1]) {
          for (let i = 0; i < 4; i++) {
            const a = base + (i - 1.5) * 0.14;
            this.spawnEnemyBullet(b.x + sx * b.radius * 0.8, b.y, a, spd, 2, col);
          }
        }
        break;
      case 'HYDRA':
        if (b.phase === 1) fan(5, 0.9, spd);
        else if (b.phase === 2) {
          fan(3, 0.4, spd * 1.2);
          ring(10, spd * 0.6, 2.2);
        } else {
          fan(7, 1.4, spd * 1.1);
          ring(14, spd * 0.5, -2.6);
        }
        break;
      case 'PHANTOM': {
        // Charge dash + shotgun.
        if (b.phase >= 2) {
          const dir = Math.sign(p.x - b.x) || 1;
          b.x += dir * 9 * 0.016;
        }
        fan(9, 1.1, spd * 1.3);
        break;
      }
      case 'NEMESIS': {
        const r = b.phase;
        if (r === 1) {
          fan(7, 1.6, spd);
        } else if (r === 2) {
          ring(18, spd * 0.75, 1.8);
          fan(3, 0.3, spd * 1.3);
        } else if (r === 3) {
          ring(24, spd * 0.7, -2.2);
          ring(12, spd * 0.5, 3.0);
        } else {
          ring(30, spd * 0.8, 2.6);
          fan(9, 2.0, spd * 1.2);
        }
        break;
      }
    }
    b.attack++;
  }

  private damageBoss(amount: number, silent = false): void {
    const b = this.boss;
    if (!b.active || b.dying) return;
    b.hp -= amount;
    if (b.hp <= 0) {
      b.hp = 0;
      b.dying = true;
      b.deathT = 0;
      this.addTrauma(TRAUMA.bossDeath);
      this.slowmo = SLOWMO.bossDeathFrames / 120;
      this.slowmoFactor = SLOWMO.bossDeathFactor;
      this.hitstop = HITSTOP.bossDeath;
      this.phase = 'BOSS_DEATH';
      this.stats.score += BOSS_CONFIGS[b.id].score;
      this.events.push({ t: 'bossDeath', id: b.id });
      this.events.push({ t: 'explode', x: b.x, y: b.y, scale: 7, color: [255, 200, 80], big: true });
    } else if (!silent) {
      this.events.push({ t: 'enemyHit', x: b.x, y: b.y, color: [255, 220, 120] });
    }
  }

  // -------------------------------------------------------------------------
  // Powerups
  // -------------------------------------------------------------------------

  private dropPowerup(x: number, y: number, kind: PowerupKind): void {
    const p = this.powerups.find((q) => !q.active);
    if (!p) return;
    p.active = true;
    p.kind = kind;
    p.x = x;
    p.y = y;
    p.z = Z.player;
    p.vx = (this.rng.next() * 2 - 1) * 1.5;
    p.vy = 1.2;
    p.life = 12;
    p.age = 0;
    p.rotation = 0;
    p.color.setRGB(1, 0.85, 0.35);
  }

  private updatePowerups(dt: number): void {
    const p = this.player;
    for (const q of this.powerups) {
      if (!q.active) continue;
      q.age += dt;
      q.life -= dt;
      q.rotation += dt * 2.4;
      q.vy = THREE.MathUtils.lerp(q.vy, -1.2, Math.min(1, dt * 1.2));
      q.vx = THREE.MathUtils.lerp(q.vx, 0, Math.min(1, dt * 1.5));
      q.x += q.vx * dt;
      q.y += q.vy * dt;

      if (q.life <= 0 || q.y < -PLAY_HALF_H - 2) {
        q.active = false;
        continue;
      }

      // Magnet toward the player when close — feels generous and is standard.
      const d = Math.hypot(p.x - q.x, p.y - q.y);
      if (!p.dead && d < 2.6) {
        q.x += (p.x - q.x) * Math.min(1, dt * 7);
        q.y += (p.y - q.y) * Math.min(1, dt * 7);
      }
      if (!p.dead && d < 0.8) {
        this.collect(q.kind);
        q.active = false;
        this.events.push({ t: 'powerup', x: q.x, y: q.y, kind: q.kind });
      }
    }
  }

  private collect(kind: PowerupKind): void {
    const p = this.player;
    switch (kind) {
      case 'weapon':
        if (p.tier < 3) {
          p.tier = (p.tier + 1) as WeaponTier;
          this.events.push({ t: p.tier === 2 ? 'chargeL2' : 'chargeL3' });
        } else {
          this.stats.score += 5000;
        }
        break;
      case 'hp':
        p.hp = Math.min(PLAYER_HP_MAX, p.hp + 8);
        break;
      case 'bomb':
        p.bombs = Math.min(4, p.bombs + 1);
        break;
      case 'ring':
        p.hp = Math.min(PLAYER_HP_MAX, p.hp + 2);
        p.ringCount++;
        break;
      case 'points':
        this.stats.score += 2500;
        break;
      case 'tech':
        p.hp = Math.min(PLAYER_HP_MAX, p.hp + 4);
        this.stats.score += 1500;
        break;
      case 'slowmo':
        this.slowmo = 0.6;
        this.slowmoFactor = 0.35;
        break;
    }
  }

  // -------------------------------------------------------------------------
  // Collisions
  // -------------------------------------------------------------------------

  private collide(): void {
    const p = this.player;

    for (const b of this.bullets) {
      if (!b.active) continue;

      if (b.friendly) {
        // vs enemies
        for (const e of this.enemies) {
          if (!e.active || !e.alive) continue;
          if (e.kind === 'mine_asteroid' && e.mineState < 3) continue;
          if (Math.hypot(b.x - e.x, b.y - e.y) < b.radius + e.radius) {
            if (b.style === 4) {
              this.missileBlast(b);
            } else {
              this.damageEnemy(e, b.damage);
            }
            b.active = false;
            break;
          }
        }
        if (!b.active) continue;

        // vs boss
        const bo = this.boss;
        if (bo.active && !bo.dying && Math.hypot(b.x - bo.x, b.y - bo.y) < b.radius + bo.radius) {
          if (b.style === 4) {
            this.missileBlast(b);
          } else {
            this.damageBoss(b.damage);
          }
          b.active = false;
        }
      } else if (!p.dead && p.invuln <= 0) {
        if (Math.hypot(b.x - p.x, b.y - p.y) < b.radius + 0.55) {
          b.active = false;
          this.hurtPlayer(b.damage);
        }
      }
    }

    // Contact damage.
    if (!p.dead && p.invuln <= 0) {
      for (const e of this.enemies) {
        if (!e.active || !e.alive) continue;
        if (e.kind === 'mine_asteroid' && e.mineState < 3) continue;
        if (Math.hypot(e.x - p.x, e.y - p.y) < e.radius + 0.6) {
          this.hurtPlayer(e.cfg.contactDamage);
          break;
        }
      }
      const bo = this.boss;
      if (
        bo.active && !bo.dying &&
        Math.hypot(bo.x - p.x, bo.y - p.y) < bo.radius * 0.75 + 0.7
      ) {
        this.hurtPlayer(3);
      }
    }
  }

  private missileBlast(b: Bullet): void {
    this.events.push({ t: 'explode', x: b.x, y: b.y, scale: 2.6, color: [255, 160, 60] });
    for (const e of this.enemies) {
      if (!e.active || !e.alive) continue;
      if (Math.hypot(b.x - e.x, b.y - e.y) < MISSILE_EXPLOSION_RADIUS * 0.22 + e.radius) {
        this.damageEnemy(e, MISSILE_EXPLOSION_DAMAGE * 0.06);
      }
    }
  }

  private damageEnemy(e: Enemy, amount: number, silent = false): void {
    if (!e.alive) return;
    e.hp -= amount;
    e.flashT = 0.12;
    this.hitsThisShot++;
    this.stats.shotsHit++;
    this.registerCombo();

    if (e.hp <= 0) {
      e.alive = false;
      e.active = false;
      const gain = Math.round(e.cfg.score * this.mult);
      this.stats.score += gain;
      this.stats.kills++;
      this.events.push({
        t: 'enemyKilled',
        x: e.x,
        y: e.y,
        kind: e.kind,
        score: gain,
        color: [
          Math.round(e.color.r * 255),
          Math.round(e.color.g * 255),
          Math.round(e.color.b * 255),
        ],
      });
      this.events.push({ t: 'explode', x: e.x, y: e.y, scale: 0.6 + e.cfg.scale * 0.7, color: [255, 180, 80] });
      this.addTrauma(e.cfg.traumaOnKill);
      this.hitstop = Math.max(this.hitstop, HITSTOP.scout * e.cfg.scale * 0.6);
      if (this.rng.next() < e.cfg.powerupDrop) {
        this.dropPowerup(e.x, e.y, this.rng.next() < 0.45 ? 'weapon' : this.rng.next() < 0.5 ? 'hp' : 'points');
      }
    } else if (!silent) {
      this.events.push({ t: 'enemyHit', x: e.x, y: e.y, color: [255, 220, 140] });
    }
  }

  private hurtPlayer(amount: number): void {
    const p = this.player;
    if (p.invuln > 0 || p.dead) return;
    p.hp -= amount;
    p.invuln = PLAYER_INVULN_FRAMES / 120;
    this.addTrauma(TRAUMA.hit);
    this.combo = 0;
    this.mult = Math.max(1, this.mult - 2);
    this.events.push({ t: 'playerHit', x: p.x, y: p.y });

    if (p.hp <= 0) {
      p.hp = 0;
      p.dead = true;
      p.deathT = 0;
      this.phase = 'PLAYER_DEATH';
      this.addTrauma(0.8);
      this.hitstop = HITSTOP.playerDeath;
      this.slowmo = SLOWMO.finisherFrames / 120;
      this.slowmoFactor = SLOWMO.finisherFactor;
      this.events.push({ t: 'playerDeath', x: p.x, y: p.y });
    }
  }

  private detonateBomb(): void {
    const p = this.player;
    this.events.push({ t: 'explode', x: p.x, y: p.y, scale: 9, color: [255, 80, 220], big: true });
    this.addTrauma(TRAUMA.bomb);
    this.hitstop = HITSTOP.bomb;
    this.slowmo = SLOWMO.bombFrames / 120;
    this.slowmoFactor = SLOWMO.bombFactor;
    this.flashT = 1;

    for (const e of this.enemies) {
      if (!e.active || !e.alive) continue;
      const d = Math.hypot(e.x - p.x, e.y - p.y);
      if (d < MISSILE_EXPLOSION_RADIUS * 0.3) this.damageEnemy(e, MISSILE_EXPLOSION_DAMAGE);
    }
    for (const b of this.bullets) {
      if (b.active && !b.friendly && Math.hypot(b.x - p.x, b.y - p.y) < 12) b.active = false;
    }
    const bo = this.boss;
    if (bo.active && !bo.dying && Math.hypot(bo.x - p.x, bo.y - p.y) < 14) {
      this.damageBoss(MISSILE_EXPLOSION_DAMAGE);
    }
  }

  // -------------------------------------------------------------------------
  // Scoring
  // -------------------------------------------------------------------------

  private registerCombo(): void {
    this.combo++;
    this.comboT = STREAK_BONUS_WINDOW_S;
    if (this.combo > 0 && this.combo % 8 === 0) {
      this.mult = Math.min(MULTIPLIER_MAX, this.mult + 1);
      this.maxMult = Math.max(this.maxMult, this.mult);
      if (this.mult >= MULTIPLIER_MAX) {
        this.hitstop = Math.max(this.hitstop, HITSTOP.multMax);
        this.events.push({ t: 'multMax' });
      }
    }
  }

  private updateScoring(dt: number): void {
    this.multDecay -= dt;
    if (this.multDecay <= 0 && this.mult > 1) {
      this.mult = Math.max(1, this.mult - 1);
      this.multDecay = MULTIPLIER_DECAY_S;
    }
    if (this.comboT > 0) {
      this.comboT -= dt;
      if (this.comboT <= 0) this.combo = 0;
    }
    this.stats.multiplier = this.mult;
    this.stats.highMultiplier = this.maxMult;
    this.stats.enemiesRemaining =
      this.enemies.filter((e) => e.active).length + this.spawnQueue.length;
  }

  /**
   * An enemy left the screen. Every escape also forfeits the PERFECT bonus
   * for the run, exactly as in the original (`_enemies_escaped == 0`).
   */
  private registerEscape(): void {
    this.stats.escapes++;
    this.perfectPossible = false;
  }

  /**
   * Diagnostics for the automated playtest: how close did friendly fire ever
   * get to a live enemy, and where are the enemies relative to the player?
   * Returns minDist = -1 when there is nothing to measure.
   */
  collisionProbe(): {
    minDist: number;
    friendly: number;
    enemies: number;
    playerY: number;
    minEnemyY: number;
    maxEnemyY: number;
  } {
    let min = Infinity;
    let friendly = 0;
    let count = 0;
    let minY = Infinity;
    let maxY = -Infinity;

    for (const e of this.enemies) {
      if (!e.active || !e.alive) continue;
      count++;
      if (e.y < minY) minY = e.y;
      if (e.y > maxY) maxY = e.y;
    }

    for (const b of this.bullets) {
      if (!b.active || !b.friendly) continue;
      friendly++;
      for (const e of this.enemies) {
        if (!e.active || !e.alive) continue;
        const d = Math.hypot(b.x - e.x, b.y - e.y);
        if (d < min) min = d;
      }
    }

    return {
      minDist: friendly > 0 && count > 0 ? min : -1,
      friendly,
      enemies: count,
      playerY: this.player.y,
      minEnemyY: count > 0 ? minY : 0,
      maxEnemyY: count > 0 ? maxY : 0,
    };
  }

  /**
   * Skip the remaining wave chain and go straight to the boss gate.
   * Test-only: it advances the run, it does not fake a result.
   */
  skipToBoss(index = 0): void {
    this.waveIndex = this.waveDefs.length;
    this.spawnQueue.length = 0;
    this.formation = null;
    for (const e of this.enemies) e.active = false;
    this.bossIndex = Math.max(0, Math.min(BOSS_ORDER.length - 1, index));
    this.beginBoss();
  }

  addTrauma(v: number): void {
    this.trauma = Math.min(1, this.trauma + v);
  }

  nearestEnemy(): number {
    let best = -1;
    let bd = Infinity;
    for (let i = 0; i < this.enemies.length; i++) {
      const e = this.enemies[i];
      if (!e.active || !e.alive) continue;
      const d = Math.hypot(e.x - this.player.x, e.y - this.player.y);
      if (d < bd) {
        bd = d;
        best = i;
      }
    }
    return best;
  }

  get comboCount(): number {
    return this.combo;
  }

  get comboTimer01(): number {
    return Math.max(0, Math.min(1, this.comboT / STREAK_BONUS_WINDOW_S));
  }

  get multiplier(): number {
    return this.mult;
  }

  get waveNumber(): number {
    return Math.min(this.waveIndex + 1, this.waveDefs.length);
  }

  get totalWaves(): number {
    return this.waveDefs.length;
  }

  get dashReady(): boolean {
    return !this.player.dashLocked;
  }

  get dashHeat01(): number {
    return this.player.heat / 100;
  }

  /** Enemies on screen, for the renderer. */
  get activeEnemies(): Enemy[] {
    return this.enemies.filter((e) => e.active);
  }

  get activeBullets(): Bullet[] {
    return this.bullets.filter((b) => b.active);
  }

  get activePowerups(): Powerup[] {
    return this.powerups.filter((q) => q.active);
  }
}

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------

function c3(c: RGB): [number, number, number] {
  return [c[0] / 255, c[1] / 255, c[2] / 255];
}

function freshStats(seed: number): RunStats {
  return {
    score: 0,
    multiplier: 1,
    highMultiplier: 1,
    kills: 0,
    escapes: 0,
    shotsFired: 0,
    shotsHit: 0,
    elapsedS: 0,
    level: 1,
    seed,
    enemiesRemaining: 0,
  };
}

function makeEnemy(): Enemy {
  return {
    active: false, alive: false, kind: 'scout', cfg: ENEMY_CONFIGS.scout,
    x: 0, y: 0, z: Z.enemy, vx: 0, vy: 0, hp: 1, maxHp: 1,
    radius: 0.5, scale: 1, rotation: 0, rotationVel: 0, fireCd: 0,
    age: 0, mineState: -1, mineTimer: 0, slot: -1, escaped: false, flashT: 0,
    color: new THREE.Color(1, 1, 1), color2: new THREE.Color(1, 1, 1),
  };
}
