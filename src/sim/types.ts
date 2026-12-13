/**
 * VOID HUNTER 3D — simulation type contracts.
 *
 * Single source of truth shared by the simulation, the renderer, the HUD and
 * the audio layer. Enumerations mirror `src/entities/enemies/enemy.py` and
 * `src/entities/enemies/boss.py` from the pygame build.
 */
import type { RGB } from '../core/palette';

// ---------------------------------------------------------------------------
// Enemies
// ---------------------------------------------------------------------------

export type EnemyKind =
  | 'scout'
  | 'cruiser'
  | 'heavy'
  | 'kamikaze'
  | 'drone'
  | 'sniper'
  | 'turret'
  | 'carrier'
  | 'sub_boss'
  | 'mine_asteroid';

export type EnemyState = 'ENTERING' | 'ENGAGING' | 'DODGING' | 'LEAVING' | 'DYING';

export interface EnemyConfig {
  kind: EnemyKind;
  hp: number;
  /** Collision radius in world units. */
  radius: number;
  score: number;
  /** Body colors: [primary, secondary, accent(rim/glow)]. */
  colors: [RGB, RGB, RGB];
  /** Fire cadence in seconds; 0 = never fires. */
  fireIntervalS: number;
  bulletSpeed: number;
  /** How deep behind the play plane it sits. */
  z: number;
  /** Relative visual scale. */
  scale: number;
  /** Camera trauma added on kill. */
  traumaOnKill: number;
  /** Contact damage to the player. */
  contactDamage: number;
  /** Chance to drop a powerup on death. */
  powerupDrop: number;
  /** Whether this archetype chases the player. */
  chaser?: boolean;
}

export const ENEMY_CONFIGS: Record<EnemyKind, EnemyConfig> = {
  scout: {
    kind: 'scout',
    hp: 3,
    radius: 0.55,
    score: 50,
    colors: [
      [200, 200, 220],
      [80, 120, 220],
      [80, 200, 255],
    ],
    fireIntervalS: 1.6,
    bulletSpeed: 4.8,
    z: -1.6,
    scale: 1,
    traumaOnKill: 0.08,
    contactDamage: 1,
    powerupDrop: 0.03,
  },
  cruiser: {
    kind: 'cruiser',
    hp: 8,
    radius: 0.85,
    score: 150,
    colors: [
      [180, 180, 200],
      [40, 160, 220],
      [120, 220, 255],
    ],
    fireIntervalS: 1.2,
    bulletSpeed: 5.4,
    z: -1.6,
    scale: 1.35,
    traumaOnKill: 0.1,
    contactDamage: 2,
    powerupDrop: 0.08,
  },
  heavy: {
    kind: 'heavy',
    hp: 26,
    radius: 1.3,
    score: 400,
    colors: [
      [220, 160, 60],
      [180, 80, 40],
      [255, 200, 80],
    ],
    fireIntervalS: 0.9,
    bulletSpeed: 6.0,
    z: -1.6,
    scale: 1.9,
    traumaOnKill: 0.2,
    contactDamage: 3,
    powerupDrop: 0.25,
  },
  kamikaze: {
    kind: 'kamikaze',
    hp: 4,
    radius: 0.6,
    score: 200,
    colors: [
      [255, 100, 60],
      [200, 40, 20],
      [255, 180, 80],
    ],
    fireIntervalS: 0,
    bulletSpeed: 0,
    z: -1.6,
    scale: 1.05,
    traumaOnKill: 0.25,
    contactDamage: 3,
    powerupDrop: 0.1,
    chaser: true,
  },
  drone: {
    kind: 'drone',
    hp: 2,
    radius: 0.42,
    score: 80,
    colors: [
      [140, 240, 220],
      [40, 160, 160],
      [80, 220, 200],
    ],
    fireIntervalS: 2.2,
    bulletSpeed: 4.5,
    z: -1.6,
    scale: 0.75,
    traumaOnKill: 0.05,
    contactDamage: 1,
    powerupDrop: 0.02,
  },
  sniper: {
    kind: 'sniper',
    hp: 10,
    radius: 0.7,
    score: 300,
    colors: [
      [220, 120, 255],
      [80, 40, 120],
      [180, 80, 220],
    ],
    fireIntervalS: 1.8,
    bulletSpeed: 11.0,
    z: -1.6,
    scale: 1.15,
    traumaOnKill: 0.18,
    contactDamage: 2,
    powerupDrop: 0.12,
  },
  turret: {
    kind: 'turret',
    hp: 18,
    radius: 0.95,
    score: 250,
    colors: [
      [160, 160, 180],
      [80, 80, 100],
      [255, 60, 40],
    ],
    fireIntervalS: 1.0,
    bulletSpeed: 5.1,
    z: -1.6,
    scale: 1.5,
    traumaOnKill: 0.15,
    contactDamage: 2,
    powerupDrop: 0.12,
  },
  carrier: {
    kind: 'carrier',
    hp: 55,
    radius: 1.7,
    score: 800,
    colors: [
      [200, 200, 220],
      [100, 100, 180],
      [80, 200, 255],
    ],
    fireIntervalS: 0.7,
    bulletSpeed: 4.5,
    z: -1.6,
    scale: 2.4,
    traumaOnKill: 0.3,
    contactDamage: 4,
    powerupDrop: 1.0,
  },
  sub_boss: {
    kind: 'sub_boss',
    hp: 120,
    radius: 1.5,
    score: 3000,
    colors: [
      [255, 140, 60],
      [180, 40, 20],
      [255, 220, 100],
    ],
    fireIntervalS: 0.35,
    bulletSpeed: 6.6,
    z: -1.6,
    scale: 2.1,
    traumaOnKill: 0.55,
    contactDamage: 4,
    powerupDrop: 1.0,
    chaser: true,
  },
  mine_asteroid: {
    kind: 'mine_asteroid',
    hp: 3,
    radius: 1.05,
    score: 120,
    colors: [
      [120, 120, 140],
      [60, 60, 80],
      [255, 100, 40],
    ],
    fireIntervalS: 1.0,
    bulletSpeed: 3.3,
    z: -1.6,
    scale: 1.4,
    traumaOnKill: 0.18,
    contactDamage: 2,
    powerupDrop: 0.5,
  },
};

// ---------------------------------------------------------------------------
// Bosses
// ---------------------------------------------------------------------------

export type BossId = 'GOLIATH' | 'HYDRA' | 'PHANTOM' | 'NEMESIS';

export interface BossConfig {
  id: BossId;
  displayName: string;
  subtitle: string;
  hp: number;
  score: number;
  radius: number;
  scale: number;
  colors: [RGB, RGB, RGB];
  speed: number;
  /** HP fractions at which the boss advances a phase. */
  phaseThresholds: number[];
  anchorY: number;
  attackCooldownS: number;
}

export const BOSS_CONFIGS: Record<BossId, BossConfig> = {
  GOLIATH: {
    id: 'GOLIATH',
    displayName: 'GOLIATH',
    subtitle: 'LEVIATHAN-CLASS SIEGE ENGINE',
    hp: 400,
    score: 5000,
    radius: 1.7,
    scale: 3.0,
    colors: [
      [200, 200, 220],
      [80, 100, 180],
      [80, 200, 255],
    ],
    speed: 1.4,
    phaseThresholds: [0.66],
    anchorY: 9.5,
    attackCooldownS: 1.5,
  },
  HYDRA: {
    id: 'HYDRA',
    displayName: 'HYDRA',
    subtitle: 'THREE-HEADED SIEGE WYRM',
    hp: 700,
    score: 8000,
    radius: 2.1,
    scale: 3.6,
    colors: [
      [220, 120, 255],
      [80, 40, 120],
      [180, 80, 220],
    ],
    speed: 1.0,
    phaseThresholds: [0.66, 0.33],
    anchorY: 9.8,
    attackCooldownS: 1.4,
  },
  PHANTOM: {
    id: 'PHANTOM',
    displayName: 'PHANTOM',
    subtitle: 'CLOAKED STRIKE FRIGATE',
    hp: 1000,
    score: 12000,
    radius: 2.3,
    scale: 3.8,
    colors: [
      [120, 80, 220],
      [40, 30, 90],
      [140, 80, 255],
    ],
    speed: 3.2,
    phaseThresholds: [0.66],
    anchorY: 9.5,
    attackCooldownS: 2.0,
  },
  NEMESIS: {
    id: 'NEMESIS',
    displayName: 'NEMESIS',
    subtitle: 'THE HUNTER THAT HUNTERS',
    hp: 2500,
    score: 20000,
    radius: 3.0,
    scale: 4.6,
    colors: [
      [255, 200, 80],
      [140, 100, 30],
      [255, 240, 140],
    ],
    speed: 0.0,
    phaseThresholds: [0.75, 0.5, 0.25],
    anchorY: 10.5,
    attackCooldownS: 2.5,
  },
};

export const BOSS_ORDER: BossId[] = ['GOLIATH', 'HYDRA', 'PHANTOM', 'NEMESIS'];

// ---------------------------------------------------------------------------
// Weapons & powerups
// ---------------------------------------------------------------------------

/** Charge level 1..3 maps to a bullet pattern. */
export type WeaponTier = 1 | 2 | 3;

export type PowerupKind =
  | 'weapon'
  | 'hp'
  | 'bomb'
  | 'ring'
  | 'tech'
  | 'points'
  | 'slowmo';

export const POWERUP_TINT: Record<PowerupKind, RGB> = {
  weapon: [255, 200, 80],
  hp: [120, 240, 120],
  bomb: [255, 80, 220],
  ring: [255, 220, 120],
  tech: [120, 220, 255],
  points: [180, 255, 120],
  slowmo: [220, 120, 255],
};

// ---------------------------------------------------------------------------
// Bullets
// ---------------------------------------------------------------------------

export type BulletOwner = 'player' | 'enemy' | 'boss' | 'missile';

export type BulletStyle =
  | 'plasma' // small round cyan bolt
  | 'heavy' // fat slow orb
  | 'laser' // beam segment
  | 'spiral' // rotating shot
  | 'wave' // sine-modulated shot
  | 'homing'; // missile

// ---------------------------------------------------------------------------
// Wave / formation
// ---------------------------------------------------------------------------

export type FormationPattern =
  | 'v_formation'
  | 'sine_sweep'
  | 'bezier_sweep'
  | 'pincer_cross'
  | 'oscillating_butterfly'
  | 'lissajous_cloud'
  | 'dice_grid';

export interface WaveSpec {
  index: number;
  archetype: EnemyKind;
  count: number;
  pattern: FormationPattern;
  telegraphS: number;
  /** Seconds the whole wave may last before it is force-cleared. */
  maxDurationS: number;
}

// ---------------------------------------------------------------------------
// Game state
// ---------------------------------------------------------------------------

export type GamePhase =
  | 'BOOT'
  | 'TITLE'
  | 'BRIEFING'
  | 'PLAYING'
  | 'BOSS_INTRO'
  | 'BOSS_FIGHT'
  | 'BOSS_DEATH'
  | 'LEVEL_CLEAR'
  | 'PLAYER_DEATH'
  | 'GAME_OVER'
  | 'PAUSED'
  | 'VICTORY';

export interface RunStats {
  score: number;
  multiplier: number;
  highMultiplier: number;
  kills: number;
  escapes: number;
  shotsFired: number;
  shotsHit: number;
  elapsedS: number;
  level: number;
  seed: number;
  /** Enemies alive plus queued spawns. Read by the HUD. */
  enemiesRemaining: number;
}

export function accuracy(stats: RunStats): number {
  if (stats.shotsFired === 0) return 0;
  return stats.shotsHit / stats.shotsFired;
}
