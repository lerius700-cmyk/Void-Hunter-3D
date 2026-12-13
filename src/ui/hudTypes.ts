/**
 * VOID HUNTER 3D — HUD contract.
 *
 * The HUD is DOM, not WebGL (per the plugin's UI rule: keep UI out of the
 * render graph unless the presentation depends on it). This file is the
 * contract the renderer/game loop fills and the HUD renders. It is imported by
 * both sides so neither drifts.
 */
import type { BossId, GamePhase, PowerupKind, WeaponTier } from '../sim/types';
import type { RGB } from '../core/palette';

export interface HudBossState {
  id: BossId;
  name: string;
  subtitle: string;
  /** 0..1 */
  hp01: number;
  phase: number;
  maxPhase: number;
  /** Per-phase segment pips, used for the segmented boss bar. */
  segments: number;
  accent: RGB;
}

export interface HudState {
  phase: GamePhase;

  // Left cluster — vitals
  score: number;
  multiplier: number;
  highMultiplier: number;
  lives: number;
  hp: number;
  hpMax: number;
  hpSegments: number;
  bombs: number;
  bombsMax: number;

  // Weapon cluster
  weaponTier: WeaponTier;
  ammo: number;
  ammoMax: number;
  laserCharge: number;
  dashHeat: number;
  dashReady: boolean;

  // Run info
  level: number;
  seedLabel: string;
  elapsedS: number;
  enemiesRemaining: number;
  combo: number;
  comboTimer01: number;

  // Boss
  boss: HudBossState | null;

  // Feedback
  /** Short transient banner: "PERFECT!", "PHASE 2", "WAVE CLEAR". */
  banner: string | null;
  bannerSub: string | null;
  bannerKind: 'info' | 'good' | 'danger' | 'boss';

  /** Floating score popups, world-positioned by the game loop. */
  popups: HudPopup[];

  /** Edge flashes for damage/bomb. 0..1 */
  vignette: number;
  damageFlash: number;
  /** 0..1 chromatic aberration boost requested by the game loop. */
  aberration: number;

  /** Collected powerups, drives the brief chip row. */
  powerupToast: { kind: PowerupKind; label: string } | null;
}

export interface HudPopup {
  id: number;
  /** Normalized screen position, 0..1 in the playfield box. */
  nx: number;
  ny: number;
  text: string;
  color: RGB;
  life01: number;
  size: number;
}

export function makeHudState(): HudState {
  return {
    phase: 'BOOT',
    score: 0,
    multiplier: 1,
    highMultiplier: 1,
    lives: 3,
    hp: 30,
    hpMax: 30,
    hpSegments: 10,
    bombs: 3,
    bombsMax: 4,
    weaponTier: 1,
    ammo: 0,
    ammoMax: 0,
    laserCharge: 0,
    dashHeat: 0,
    dashReady: true,
    level: 1,
    seedLabel: '------',
    elapsedS: 0,
    enemiesRemaining: 0,
    combo: 0,
    comboTimer01: 0,
    boss: null,
    banner: null,
    bannerSub: null,
    bannerKind: 'info',
    popups: [],
    vignette: 0,
    damageFlash: 0,
    aberration: 0,
    powerupToast: null,
  };
}

export function formatTime(s: number): string {
  const m = Math.floor(s / 60);
  const r = Math.floor(s % 60);
  return `${m}:${r.toString().padStart(2, '0')}`;
}

export function formatScore(n: number): string {
  return Math.floor(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/** Which bus a volume control drives. */
export type VolumeKey = 'music' | 'sfx' | 'master';

/** Input snapshot the HUD uses to render screen chrome. */
export interface HudActions {
  start(): void;
  pause(): void;
  resume(): void;
  restart(): void;
  quitToTitle(): void;
  toggleMute(): void;
  togglePostFx(): void;
  /** A volume control was clicked. `dir` is +1 (louder) or -1 (quieter). */
  adjustVolume(which: VolumeKey, dir: 1 | -1): void;
}
