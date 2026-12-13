/// <reference types="vite/client" />
/**
 * VOID HUNTER 3D — DOM/CSS cockpit HUD.
 *
 * Everything here is plain DOM + CSS: no WebGL, no canvas, no images, no
 * network fonts. The renderer owns the playfield; this class frames it and
 * paints the chrome on top.
 *
 * Design notes
 *  - The playfield box is measured from the real `<canvas>` rect and published as
 *    CSS custom properties (`--play-*`), so the overlay tracks resizes without
 *    duplicating layout math in JS. A `ResizeObserver` marks the measure dirty;
 *    `update()` only touches layout when it is.
 *  - `update()` is a strict diff: every write is guarded by a comparison against
 *    the previous value, so steady-state per-frame cost is a handful of compares.
 *  - Floating popups and toasts are node pools with hard caps. Repeated spawns
 *    recycle nodes; the DOM never grows without bound.
 */

import './hud.css';

import { PALETTE, THEMES, css, mix } from '../core/palette';
import type { RGB, ThemeName } from '../core/palette';
import { formatScore, formatTime } from './hudTypes';
import type { HudActions, HudPopup, HudState, VolumeKey } from './hudTypes';

// ---------------------------------------------------------------------------
// Tuning
// ---------------------------------------------------------------------------

/** Hard cap on live floating score popups (extras are dropped, oldest first). */
const MAX_POPUPS = 24;
/** Hard cap on simultaneous manual toasts. */
const MAX_TOASTS = 3;
/** Hard cap on HP cells and boss-bar cells. */
const MAX_CELLS = 24;
/** Hard cap on life and bomb glyph slots. */
const MAX_GLYPHS = 12;

const BANNER_HOLD_S = 1.7;
const POWERUP_HOLD_S = 2.2;
const TOAST_LIFE_S = 2.0;
const PULSE_S = 0.34;
const POP_LIFT_PX = 44;

/** Popup font sizes are authored against a 320px-wide reference playfield. */
const POPUP_REF_W = 320;
const POPUP_MIN_PX = 11;
const POPUP_MAX_PX = 46;

const ROMAN: Readonly<Record<number, string>> = { 1: 'I', 2: 'II', 3: 'III' };
const BEST_SCORE_KEY = 'vh3d.bestScore';

type ScreenKey = 'title' | 'briefing' | 'pause' | 'gameover' | 'victory';
type ResultKey = 'gameover' | 'victory';
type ToggleKey = 'mute' | 'postfx';

const SCREEN_FOR_PHASE: Readonly<Partial<Record<HudState['phase'], ScreenKey>>> = {
  TITLE: 'title',
  BRIEFING: 'briefing',
  PAUSED: 'pause',
  GAME_OVER: 'gameover',
  VICTORY: 'victory',
};

/** Phases where the low-chrome in-play HUD stays mounted. */
const PLAY_PHASES: ReadonlySet<HudState['phase']> = new Set<HudState['phase']>([
  'PLAYING',
  'BOSS_INTRO',
  'BOSS_FIGHT',
  'BOSS_DEATH',
  'PLAYER_DEATH',
  'LEVEL_CLEAR',
  'PAUSED',
]);

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

function mk<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  parent: HTMLElement,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  parent.appendChild(node);
  return node;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/** Quantize to `step` so float jitter never triggers a DOM write. */
function q(v: number, step: number): number {
  return Math.round(v / step) * step;
}

function pct(v: number): string {
  return `${Math.round(clamp01(v) * 100)}%`;
}

function rgbTriplet(rgb: RGB): string {
  return `${rgb[0]} ${rgb[1]} ${rgb[2]}`;
}

/**
 * Normalize a heat/charge meter to 0..1. The sim reports `dashHeat` on a 0..100
 * scale (see `core/settings.ts`) while the other meters are already 0..1, so a
 * value above 1 is treated as a 0..100 reading.
 */
function unit(v: number): number {
  if (!Number.isFinite(v) || v <= 0) return 0;
  return v > 1 ? clamp01(v / 100) : clamp01(v);
}

// ---------------------------------------------------------------------------
// Optional screen data
// ---------------------------------------------------------------------------

/**
 * Run facts the `HudState` contract does not carry but the end screens need.
 * Every field is optional; the HUD degrades to `—` when one is missing.
 */
export interface HudScreenInfo {
  /** Previous best score. Falls back to a `localStorage` record. */
  bestScore?: number;
  /** Shot accuracy, 0..1. */
  accuracy01?: number;
  /** Enemy kills this run. */
  kills?: number;
  /** Reflected by the title-screen SOUND toggle. */
  muted?: boolean;
  /** Reflected by the title-screen POST-FX toggle. */
  postFx?: boolean;
}

// ---------------------------------------------------------------------------
// Internal slots
// ---------------------------------------------------------------------------

interface PopupSlot {
  node: HTMLElement;
  /** Generation stamp of the last frame this slot was seen in. */
  gen: number;
  text: string;
  color: string;
  x: number;
  y: number;
  a: number;
  size: number;
}

interface ToastSlot {
  node: HTMLElement;
  label: HTMLElement;
  sub: HTMLElement;
  text: string;
  subText: string;
  kind: string;
  on: boolean;
  ttl: number;
}

interface MeterRefs {
  row: HTMLElement;
  /** The fill bar inside the track — resolved once, not on every frame. */
  fill: HTMLElement;
  value: HTMLElement;
}

// ---------------------------------------------------------------------------
// Hud
// ---------------------------------------------------------------------------

export class Hud {
  /** Overlay root. Exposed so the game loop can measure the playfield box. */
  readonly element: HTMLElement;

  private readonly frame: HTMLElement;
  private readonly chrome: HTMLElement;

  // --- top-left cluster ---
  private readonly scoreEl: HTMLElement;
  private readonly multEl: HTMLElement;
  private readonly comboEl: HTMLElement;
  private readonly comboCount: HTMLElement;

  // --- top-right cluster ---
  private readonly levelEl: HTMLElement;
  private readonly seedEl: HTMLElement;
  private readonly timeEl: HTMLElement;

  // --- bottom-left cluster ---
  private readonly hpEl: HTMLElement;
  private readonly livesEl: HTMLElement;
  private readonly bombsEl: HTMLElement;

  // --- bottom-right cluster ---
  private readonly tierEl: HTMLElement;
  private readonly ammo: MeterRefs;
  private readonly laser: MeterRefs;
  private readonly dash: MeterRefs;
  private readonly overheatEl: HTMLElement;

  // --- boss / feedback ---
  private readonly bossEl: HTMLElement;
  private readonly bossName: HTMLElement;
  private readonly bossSub: HTMLElement;
  private readonly bossPhase: HTMLElement;
  private readonly bossBar: HTMLElement;
  private readonly popupLayer: HTMLElement;
  private readonly bannerEl: HTMLElement;
  private readonly bannerText: HTMLElement;
  private readonly bannerSub: HTMLElement;
  private readonly toastLayer: HTMLElement;
  private readonly powerupEl: HTMLElement;
  private readonly powerupText: HTMLElement;
  private readonly powerupSub: HTMLElement;

  // --- screens ---
  private readonly screens = new Map<ScreenKey, HTMLElement>();
  private readonly toggles = new Map<ToggleKey, HTMLButtonElement>();
  private readonly stats = new Map<ScreenKey, Map<string, HTMLElement>>();
  private readonly titleFoot: HTMLElement;
  private readonly briefingFoot: HTMLElement;
  private activeScreen: ScreenKey | null = null;

  // --- measurement ---
  private canvas: HTMLCanvasElement | null = null;
  private canvasMisses = 0;
  private probeTick = 0;
  private started = false;
  private resizeObserver: ResizeObserver | null = null;
  private needsMeasure = true;
  private playW = 0;
  private fade = 1;

  // --- pools ---
  private readonly popupFree: PopupSlot[] = [];
  private readonly popupLive = new Map<number, PopupSlot>();
  private readonly toasts: ToastSlot[] = [];
  private hpCells: HTMLElement[] = [];
  private bossCells: HTMLElement[] = [];

  // --- timers / phase ---
  private phase: HudState['phase'] = 'BOOT';
  private gen = 0;
  private bannerKey = '';
  private bannerT = 0;
  private bannerOn = false;
  private powerupKey = '';
  private powerupT = 0;
  private powerupOn = false;
  private hpHitT = 0;
  private readonly pulseTimers = new Map<HTMLElement, number>();
  private actions: HudActions | null = null;
  /** The percentage readouts of the pause screen's volume rows. */
  private readonly volValues = new Map<VolumeKey, HTMLElement>();
  private readonly reducedMotion: boolean;
  private info: HudScreenInfo = {};

  /** Previous-frame snapshot; NaN / '' force the first write. */
  private readonly prev = {
    top: NaN, left: NaN, w: NaN, h: NaN,
    phase: '',
    playChrome: false,
    score: NaN, mult: NaN, high: NaN, hot: false,
    hp: NaN, hpMax: NaN, cells: NaN, hpLow: false, lives: NaN, bombs: NaN,
    level: NaN, seed: '', time: '',
    tier: NaN, ammo: NaN, ammoMax: NaN, ammoOn: true, bombsMax: NaN, laser: NaN, dash: NaN, dashReady: false,
    combo: NaN, comboOn: false, comboT: NaN,
    vignette: NaN, flash: NaN, ab: NaN, danger: NaN,
    bossOn: false, bossId: '', bossHp: NaN, bossCells: NaN, bossPhase: '', bossSub: '', bossAccent: '',
    bannerKey: '', powerupKey: '',
    resultScreen: '', rScore: NaN, rBest: NaN, rAcc: '', rKills: '', rTime: NaN, rSeed: '',
    brief: '', title: '',
  };

  /**
   * Mounts the overlay into `root` (defaults to `#hud-root`, else `document.body`)
   * and builds all of its own DOM. Returns immediately.
   *
   * @param root - Container element; defaults to `#hud-root` or `document.body`.
   * @param theme - Palette theme; tints every accent-driven custom property.
   */
  constructor(
    root?: HTMLElement,
    theme: 'blue_void' | 'pink_void' | 'mars' | 'teal' | 'purple_dusk' | 'gold_amber' = 'blue_void',
  ) {
    this.reducedMotion =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const host = root ?? document.getElementById('hud-root') ?? document.body;
    this.element = mk('div', 'vh-hud', host);
    this.element.dataset['phase'] = 'BOOT';
    this.applyTheme(theme);

    // ---- playfield frame -------------------------------------------------
    this.frame = mk('div', 'vh-hud__frame', this.element);
    for (const c of ['tl', 'tr', 'bl', 'br'] as const) {
      mk('div', `vh-hud__corner vh-hud__corner--${c}`, this.frame);
    }
    mk('div', 'vh-hud__danger', this.frame);
    mk('div', 'vh-hud__vignette', this.frame);
    mk('div', 'vh-hud__flash', this.frame);
    mk('div', 'vh-hud__aberration', this.frame);

    // ---- play chrome -----------------------------------------------------
    this.chrome = mk('div', 'vh-hud__chrome', this.frame);

    const topRow = mk('div', 'vh-hud__row', this.chrome);
    const leftTop = mk('div', 'vh-hud__col', topRow);
    this.scoreEl = mk('div', 'vh-hud__score', leftTop);
    this.scoreEl.textContent = '0';
    this.multEl = mk('div', 'vh-hud__mult', leftTop);
    this.multEl.textContent = 'x1';
    this.comboEl = mk('div', 'vh-hud__combo', leftTop);
    this.comboCount = mk('b', '', this.comboEl);
    this.comboCount.textContent = '0';
    mk('i', '', mk('div', 'vh-hud__combo-bar', this.comboEl));

    const rightTop = mk('div', 'vh-hud__col vh-hud__col--end', topRow);
    const meta = mk('div', 'vh-hud__meta', rightTop);
    this.levelEl = mk('b', '', meta);
    this.seedEl = mk('span', '', meta);
    this.timeEl = mk('span', '', meta);

    mk('div', '', this.chrome); // flexible middle row

    const bottomRow = mk('div', 'vh-hud__row vh-hud__row--bottom', this.chrome);

    const leftBottom = mk('div', 'vh-hud__col', bottomRow);
    this.hpEl = mk('div', 'vh-hud__hp', leftBottom);
    const glyphs = mk('div', 'vh-hud__glyphs', leftBottom);
    this.livesEl = mk('i', '', glyphs);
    this.bombsEl = mk('i', '', glyphs);

    const rightBottom = mk('div', 'vh-hud__col vh-hud__col--end', bottomRow);
    this.tierEl = mk('div', 'vh-hud__tier', rightBottom);
    mk('small', '', this.tierEl).textContent = 'TIER';
    mk('b', '', this.tierEl).textContent = 'I';
    this.ammo = this.mkMeter(rightBottom, 'vh-hud__meter--ammo', 'AMMO');
    this.laser = this.mkMeter(rightBottom, 'vh-hud__meter--laser', 'LASER');
    this.dash = this.mkMeter(rightBottom, 'vh-hud__meter--dash', 'DASH');
    this.overheatEl = mk('div', 'vh-hud__overheat', rightBottom);
    this.overheatEl.textContent = 'OVERHEATED';

    // ---- boss bar --------------------------------------------------------
    this.bossEl = mk('div', 'vh-hud__boss', this.frame);
    const bossHead = mk('div', 'vh-hud__boss-head', this.bossEl);
    const bossIdWrap = mk('div', 'vh-hud__col', bossHead);
    this.bossName = mk('div', 'vh-hud__boss-name', bossIdWrap);
    this.bossSub = mk('div', 'vh-hud__boss-sub', bossIdWrap);
    this.bossPhase = mk('div', 'vh-hud__boss-phase', bossHead);
    this.bossBar = mk('div', 'vh-hud__boss-bar', this.bossEl);

    // ---- feedback layers -------------------------------------------------
    this.popupLayer = mk('div', 'vh-hud__popups', this.frame);

    this.bannerEl = mk('div', 'vh-hud__banner', this.frame);
    this.bannerText = mk('b', '', this.bannerEl);
    this.bannerSub = mk('span', '', this.bannerEl);

    this.toastLayer = mk('div', 'vh-hud__toasts', this.frame);
    this.powerupEl = mk('div', 'vh-hud__toast', this.toastLayer);
    this.powerupText = mk('b', '', this.powerupEl);
    this.powerupSub = mk('span', '', this.powerupEl);
    for (let i = 0; i < MAX_TOASTS; i++) this.toasts.push(this.mkToast());

    // ---- screens ---------------------------------------------------------
    this.titleFoot = this.mkTitle(this.mkScreen('title'));
    this.briefingFoot = this.mkBriefing(this.mkScreen('briefing'));
    this.mkPause(this.mkScreen('pause'));
    this.mkResults('gameover', this.mkScreen('gameover'), 'GAME OVER', 'RUN TERMINATED', 'PRESS ENTER TO RETRY');
    this.mkResults('victory', this.mkScreen('victory'), 'VOID CLEARED', 'NEMESIS DOWN', 'PRESS ENTER TO FLY AGAIN');

    mk('div', 'vh-hud__scan', this.frame);

    // Nothing from the play chrome is shown until a play phase says so.
    this.chrome.style.display = 'none';
    this.popupLayer.style.display = 'none';

    // ---- measurement -----------------------------------------------------
    window.addEventListener('resize', this.onViewportChange);
    window.addEventListener('orientationchange', this.onViewportChange);
    this.measure();
  }

  // =========================================================================
  // Public API
  // =========================================================================

  /**
   * Diffed per-frame update. Cheap in steady state: every DOM write is guarded
   * by a comparison against the previous frame's value.
   *
   * @param state - Filled by the game loop each frame.
   * @param dtSeconds - Frame delta, used for the HUD's own transient timers
   *   (banner hold, toast expiry, powerup chip auto-dismiss).
   */
  update(state: HudState, dtSeconds: number): void {
    const dt = Number.isFinite(dtSeconds) && dtSeconds > 0 ? dtSeconds : 0;
    this.tickTimers(dt);
    // Cheap re-probe so the overlay snaps onto the canvas even when the
    // renderer mounts it long after the HUD was constructed.
    if (this.canvas === null) {
      this.probeTick++;
      if (this.probeTick >= 30) {
        this.probeTick = 0;
        this.needsMeasure = true;
      }
    }
    if (this.needsMeasure) {
      this.needsMeasure = false;
      this.measure();
    }
    this.phase = state.phase;
    this.syncPhaseClass(state.phase);
    this.syncScreens(state);
    this.syncFx(state);
    this.syncChrome(state);
    this.syncBoss(state);
    this.syncPopups(state.popups);
    this.syncFeedback(state);
    this.started = true;
  }

  /**
   * Wires the screen chrome: Enter/Space (start, resume, retry), Esc/P (pause),
   * R (restart), Q (quit to title), M (mute), F (post-FX), C (scanline toggle)
   * plus clicks on the title-screen toggles. Calling it twice is safe — the
   * previous binding is dropped first.
   */
  bind(actions: HudActions): void {
    this.unbind();
    this.actions = actions;
    window.addEventListener('keydown', this.onKeyDown);
    this.toggles.get('mute')?.addEventListener('click', this.onClickMute);
    this.toggles.get('postfx')?.addEventListener('click', this.onClickPostFx);
  }

  /** Removes every listener registered by `bind()` and drops the action hooks. */
  unbind(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    this.toggles.get('mute')?.removeEventListener('click', this.onClickMute);
    this.toggles.get('postfx')?.removeEventListener('click', this.onClickPostFx);
    this.actions = null;
  }

  /**
   * Pushes a transient toast (powerup pickup, boss warning). Slots are recycled
   * — at most `MAX_TOASTS` are ever live — and each auto-expires.
   *
   * @param text - Main line.
   * @param sub - Optional dim second line.
   * @param kind - Drives the toast color.
   */
  toast(text: string, sub = '', kind: HudState['bannerKind'] = 'info'): void {
    const slot = this.toasts.find((t) => t.ttl <= 0) ?? this.toasts[0];
    slot.text = text;
    slot.subText = sub;
    slot.kind = kind;
    slot.ttl = TOAST_LIFE_S;
    if (slot.on) {
      // Already visible: refresh the payload in place, no re-animation.
      slot.label.textContent = text;
      slot.sub.textContent = sub;
      slot.sub.style.display = sub ? '' : 'none';
      slot.node.dataset['kind'] = kind;
    }
  }

  /** Fades the whole overlay for scene transitions. `v` is clamped to 0..1. */
  setOpacity(v: number): void {
    const next = Number.isFinite(v) ? clamp01(v) : 1;
    if (Math.abs(next - this.fade) < 0.01) return;
    this.fade = next;
    this.element.style.setProperty('--vh-fade', next.toFixed(2));
  }

  /**
   * Optional data for the end screens that `HudState` does not carry (best
   * score, accuracy, kills) and the visual state of the two title toggles.
   * Every field is optional; omitted fields fall back to `—`.
   */
  setScreenInfo(info: HudScreenInfo): void {
    this.info = info;
    if (info.muted !== undefined) this.setToggle('mute', !info.muted);
    if (info.postFx !== undefined) this.setToggle('postfx', !info.postFx);
  }

  /** Paint the three volume percentages of the pause screen. */
  setVolumes(v: { music: number; sfx: number; master: number }): void {
    for (const [key, el] of this.volValues) {
      el.textContent = pct(v[key]);
    }
  }

  /** Unbinds, disconnects observers, cancels pending timers and removes the DOM. */
  destroy(): void {
    this.unbind();
    for (const id of this.pulseTimers.values()) window.clearTimeout(id);
    this.pulseTimers.clear();
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    window.removeEventListener('resize', this.onViewportChange);
    window.removeEventListener('orientationchange', this.onViewportChange);
    this.element.remove();
    this.popupLive.clear();
    this.popupFree.length = 0;
    this.toasts.length = 0;
    this.hpCells = [];
    this.bossCells = [];
  }

  // =========================================================================
  // DOM construction
  // =========================================================================

  private mkMeter(parent: HTMLElement, mod: string, label: string): MeterRefs {
    const row = mk('div', `vh-hud__meter ${mod}`, parent);
    const track = mk('div', 'vh-hud__track', row);
    const fill = mk('i', '', track);
    const cap = mk('span', '', row);
    cap.textContent = label;
    const value = mk('span', 'vh-hud__meter-value', row);
    value.textContent = '0';
    return { row, fill, value };
  }

  private mkToast(): ToastSlot {
    const node = mk('div', 'vh-hud__toast', this.toastLayer);
    const label = mk('b', '', node);
    const sub = mk('span', '', node);
    return { node, label, sub, text: '', subText: '', kind: '', on: false, ttl: 0 };
  }

  private mkScreen(key: ScreenKey): HTMLElement {
    const node = mk('div', 'vh-hud__screen', this.frame);
    node.dataset['screen'] = key;
    this.screens.set(key, node);
    return node;
  }

  private mkKicker(parent: HTMLElement, text: string): void {
    const k = mk('div', 'vh-hud__kicker', parent);
    k.textContent = text;
  }

  private mkTitleLine(parent: HTMLElement, text: string, sizeCqw: number): void {
    const h = mk('h1', 'vh-hud__title', parent);
    h.style.fontSize = `${sizeCqw}cqw`;
    h.textContent = text;
  }

  private mkLede(parent: HTMLElement, text: string): void {
    const p = mk('p', 'vh-hud__lede', parent);
    p.textContent = text;
  }

  private mkPrompt(parent: HTMLElement, text: string): void {
    const p = mk('div', 'vh-hud__prompt', parent);
    p.textContent = text;
  }

  private mkHints(parent: HTMLElement, hints: ReadonlyArray<readonly [string, string]>): void {
    const row = mk('div', 'vh-hud__hints', parent);
    for (const [key, label] of hints) {
      const item = mk('span', '', row);
      const kbd = mk('kbd', '', item);
      kbd.textContent = key;
      item.appendChild(document.createTextNode(` ${label}`));
    }
  }

  private mkToggle(parent: HTMLElement, key: ToggleKey, label: string, hotkey: string): void {
    const btn = mk('button', 'vh-hud__toggle', parent);
    btn.type = 'button';
    btn.dataset['on'] = '1';
    btn.textContent = `${label} [${hotkey}] `;
    mk('b', '', btn).textContent = 'ON';
    this.toggles.set(key, btn);
  }

  /** @returns The title screen's footer node (best score / level line). */
  private mkTitle(s: HTMLElement): HTMLElement {
    this.mkKicker(s, 'SECTOR 7 · DEEP VOID');
    const h = mk('h1', 'vh-hud__title', s);
    h.textContent = 'VOID HUNTER ';
    mk('em', '', h).textContent = '3D';
    this.mkLede(s, 'ROGUELIKE VERTICAL SHMUP · FOUR HUNTERS · ONE VOID');
    mk('div', 'vh-hud__rule', s);

    const dl = mk('dl', 'vh-hud__legend', s);
    const rows: ReadonlyArray<readonly [string, string]> = [
      ['WASD / ARROWS', 'MOVE'],
      ['SPACE / HOLD', 'FIRE'],
      ['SHIFT', 'DASH'],
      ['X', 'BOMB'],
      ['ESC / P', 'PAUSE'],
      ['M · F · C', 'SOUND · POST-FX · SCANLINES'],
    ];
    for (const [k, v] of rows) {
      const dt = mk('dt', '', dl);
      dt.textContent = k;
      const dd = mk('dd', '', dl);
      dd.textContent = v;
    }

    const toggles = mk('div', 'vh-hud__toggles', s);
    this.mkToggle(toggles, 'mute', 'SOUND', 'M');
    this.mkToggle(toggles, 'postfx', 'POST-FX', 'F');

    this.mkPrompt(s, 'PRESS ENTER TO START');
    const foot = mk('div', 'vh-hud__foot', s);
    foot.textContent = 'BEST 0';
    return foot;
  }

  private mkBriefing(s: HTMLElement): HTMLElement {
    this.mkKicker(s, 'MISSION BRIEFING');
    this.mkTitleLine(s, 'SECTOR CLEARANCE', 7);
    this.mkLede(s, 'HOLD THE LINE. COLLECT POWERUPS. BREAK THE HUNTER.');
    const foot = mk('div', 'vh-hud__foot', s);
    foot.textContent = 'LEVEL 1 · SEED ------';
    this.mkPrompt(s, 'PRESS ENTER TO LAUNCH');
    return foot;
  }

  private mkPause(s: HTMLElement): void {
    this.mkKicker(s, 'SYSTEM HOLD');
    this.mkTitleLine(s, 'PAUSED', 9);
    this.mkLede(s, 'SIMULATION SUSPENDED');
    this.mkVolumeRows(s);
    this.mkHints(s, [
      ['ESC', 'RESUME'],
      ['R', 'RESTART'],
      ['Q', 'QUIT TO TITLE'],
    ]);
    this.mkPrompt(s, 'PRESS ESC TO RESUME');
  }

  /**
   * Builds the three volume rows of the pause screen. The HUD does not own the
   * values: it paints them and reports the clicks, and `Game` decides what
   * they mean.
   */
  private mkVolumeRows(parent: HTMLElement): void {
    const wrap = mk('div', 'vh-hud__vols', parent);
    const rows: ReadonlyArray<readonly [VolumeKey, string, number]> = [
      ['music', 'MÚSICA', 90],
      ['sfx', 'EFECTOS', 85],
      ['master', 'MASTER', 80],
    ];
    for (const [key, label, initial] of rows) {
      const row = mk('div', 'vh-hud__vol', wrap);
      row.dataset['vol'] = key;

      const name = mk('span', 'vh-hud__vol-label', row);
      name.textContent = label;

      const minus = mk('button', 'vh-hud__vol-btn', row);
      minus.type = 'button';
      minus.dataset['dir'] = '-1';
      minus.textContent = '−';
      minus.setAttribute('aria-label', `Bajar ${label}`);

      const val = mk('b', 'vh-hud__vol-val', row);
      val.textContent = `${initial}%`;

      const plus = mk('button', 'vh-hud__vol-btn', row);
      plus.type = 'button';
      plus.dataset['dir'] = '1';
      plus.textContent = '+';
      plus.setAttribute('aria-label', `Subir ${label}`);

      minus.addEventListener('click', () => this.actions?.adjustVolume(key, -1));
      plus.addEventListener('click', () => this.actions?.adjustVolume(key, +1));

      this.volValues.set(key, val);
    }
  }

  /**
   * Builds a results screen. The caller must pass the element returned by
   * `mkScreen(key)` — `key` is only used to namespace the stat map.
   */
  private mkResults(
    key: ResultKey,
    s: HTMLElement,
    title: string,
    kicker: string,
    prompt: string,
  ): void {
    this.mkKicker(s, kicker);
    this.mkTitleLine(s, title, 8);
    const stats = mk('div', 'vh-hud__stats', s);

    const add = (id: string, label: string, hero = false): void => {
      const cell = mk('div', `vh-hud__stat${hero ? ' vh-hud__stat--hero' : ''}`, stats);
      cell.dataset['id'] = id;
      mk('span', '', cell).textContent = label;
      const val = mk('b', '', cell);
      val.textContent = '—';
      this.statMap(key).set(id, val);
    };
    add('score', 'FINAL SCORE', true);
    add('best', 'BEST');
    add('accuracy', 'ACCURACY');
    add('kills', 'KILLS');
    add('time', 'TIME');
    add('seed', 'SEED');
    this.mkPrompt(s, prompt);
  }

  private statMap(key: ScreenKey): Map<string, HTMLElement> {
    let map = this.stats.get(key);
    if (!map) {
      map = new Map<string, HTMLElement>();
      this.stats.set(key, map);
    }
    return map;
  }

  // =========================================================================
  // Theme + measurement
  // =========================================================================

  private applyTheme(theme: ThemeName): void {
    const accent = THEMES[theme].accent;
    const ink = mix(PALETTE['='], accent, 0.22);
    const style = this.element.style;
    style.setProperty(
      '--vh-mono',
      'ui-monospace, "Cascadia Mono", "SF Mono", Menlo, Consolas, "DejaVu Sans Mono", monospace',
    );
    style.setProperty('--accent', css(accent));
    style.setProperty('--accent-rgb', rgbTriplet(accent));
    style.setProperty('--ink', css(ink));
    style.setProperty('--ink-rgb', rgbTriplet(ink));
    style.setProperty('--warn', css(PALETTE['r']));
    style.setProperty('--warn-rgb', rgbTriplet(PALETTE['r']));
    style.setProperty('--good', css(PALETTE['g']));
    style.setProperty('--good-rgb', rgbTriplet(PALETTE['g']));
    style.setProperty('--gold', css(PALETTE['y']));
    style.setProperty('--gold-rgb', rgbTriplet(PALETTE['y']));
    style.setProperty('--panel', css(mix(PALETTE['n'], accent, 0.12), 0.55));
  }

  private readonly onViewportChange = (): void => {
    this.needsMeasure = true;
  };

  private readonly onCanvasResize = (): void => {
    this.needsMeasure = true;
  };

  /** Finds the renderer canvas, re-probing occasionally until it is in the DOM. */
  private resolveCanvas(): HTMLCanvasElement | null {
    if (this.canvas?.isConnected) return this.canvas;
    if (this.canvasMisses % 30 !== 0) return null;
    this.canvasMisses++;
    const found = document.querySelector('canvas');
    this.canvas = found instanceof HTMLCanvasElement ? found : null;
    if (this.canvas) this.resizeObserver?.observe(this.canvas);
    return this.canvas;
  }

  /** Publishes the playfield box as CSS custom properties. Event-driven, not polled. */
  private measure(): void {
    const canvas = this.resolveCanvas();
    let left: number;
    let top: number;
    let w: number;
    let h: number;

    if (canvas) {
      const r = canvas.getBoundingClientRect();
      if (r.width <= 1 || r.height <= 1) return; // laid out but not sized yet
      left = r.left;
      top = r.top;
      w = r.width;
      h = r.height;
    } else {
      // No canvas yet: centre a 9:16 box so the chrome still frames sensibly.
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      h = vh;
      w = (h * 9) / 16;
      if (w > vw) {
        w = vw;
        h = (w * 16) / 9;
      }
      left = (vw - w) / 2;
      top = (vh - h) / 2;
    }

    // Clamp into the viewport so an oversized canvas cannot clip the overlay.
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    left = Math.max(0, Math.min(left, Math.max(0, vw - 1)));
    top = Math.max(0, Math.min(top, Math.max(0, vh - 1)));
    w = Math.max(1, Math.min(w, vw - left));
    h = Math.max(1, Math.min(h, vh - top));

    this.playW = w;
    if (!this.resizeObserver && typeof ResizeObserver === 'function') {
      this.resizeObserver = new ResizeObserver(this.onCanvasResize);
      if (this.canvas) this.resizeObserver.observe(this.canvas);
    }

    const p = this.prev;
    if (p.top !== top) { p.top = top; this.element.style.setProperty('--play-top', `${top.toFixed(1)}px`); }
    if (p.left !== left) { p.left = left; this.element.style.setProperty('--play-left', `${left.toFixed(1)}px`); }
    if (p.w !== w) { p.w = w; this.element.style.setProperty('--play-width', `${w.toFixed(1)}px`); }
    if (p.h !== h) { p.h = h; this.element.style.setProperty('--play-height', `${h.toFixed(1)}px`); }
  }

  // =========================================================================
  // Timers
  // =========================================================================

  private tickTimers(dt: number): void {
    if (this.hpHitT > 0) {
      this.hpHitT -= dt;
      if (this.hpHitT <= 0) {
        this.hpHitT = 0;
        this.hpEl.classList.remove('is-hit');
      }
    }
    if (this.bannerT > 0) {
      this.bannerT -= dt;
      if (this.bannerT <= 0 && this.bannerOn) {
        this.bannerOn = false;
        this.bannerEl.classList.remove('is-on');
      }
    }
    if (this.powerupT > 0) {
      this.powerupT -= dt;
      if (this.powerupT <= 0 && this.powerupOn) {
        this.powerupOn = false;
        this.powerupEl.classList.remove('is-on');
      }
    }
    for (const t of this.toasts) {
      if (t.ttl > 0) t.ttl -= dt;
      if (t.ttl < 0) t.ttl = 0;
    }
  }

  /** One-shot CSS-class pulse; re-entrant per node and cancelled on destroy. */
  private pulse(node: HTMLElement, cls: string): void {
    if (this.reducedMotion || !this.started) return;
    node.classList.add(cls);
    const existing = this.pulseTimers.get(node);
    if (existing !== undefined) window.clearTimeout(existing);
    this.pulseTimers.set(
      node,
      window.setTimeout(() => {
        this.pulseTimers.delete(node);
        node.classList.remove(cls);
      }, PULSE_S * 1000),
    );
  }

  // =========================================================================
  // Update — phase / screens
  // =========================================================================

  private syncPhaseClass(phase: HudState['phase']): void {
    if (this.prev.phase === phase) return;
    this.prev.phase = phase;
    this.element.dataset['phase'] = phase;
  }

  private syncScreens(s: HudState): void {
    const play = PLAY_PHASES.has(s.phase);
    if (this.prev.playChrome !== play) {
      this.prev.playChrome = play;
      this.chrome.style.display = play ? '' : 'none';
      this.popupLayer.style.display = play ? '' : 'none';
      this.bossEl.style.visibility = play ? '' : 'hidden';
    }

    const key = SCREEN_FOR_PHASE[s.phase] ?? null;
    if (key !== this.activeScreen) {
      if (this.activeScreen) this.screens.get(this.activeScreen)?.classList.remove('is-on');
      this.activeScreen = key;
      if (key) this.screens.get(key)?.classList.add('is-on');
    }

    if (key === 'gameover' || key === 'victory') this.fillResults(key, s);
    else if (key === 'briefing') this.fillBriefing(s);
    else if (key === 'title') this.fillTitle(s);
  }

  private fillResults(key: ResultKey, s: HudState): void {
    const p = this.prev;
    if (p.resultScreen !== key) {
      p.resultScreen = key;
      p.rScore = NaN;
      p.rBest = NaN;
      p.rAcc = '';
      p.rKills = '';
      p.rTime = NaN;
      p.rSeed = '';
    }
    if (p.rScore !== s.score) {
      p.rScore = s.score;
      this.setStat(key, 'score', formatScore(s.score));
      const best = this.resolveBest(s.score);
      if (p.rBest !== best) {
        p.rBest = best;
        this.setStat(key, 'best', best > 0 ? formatScore(best) : '—');
      }
    }
    const acc = this.info.accuracy01 === undefined ? '—' : pct(this.info.accuracy01);
    if (p.rAcc !== acc) { p.rAcc = acc; this.setStat(key, 'accuracy', acc); }
    const kills = this.info.kills === undefined ? '—' : String(this.info.kills);
    if (p.rKills !== kills) { p.rKills = kills; this.setStat(key, 'kills', kills); }
    if (p.rTime !== s.elapsedS) { p.rTime = s.elapsedS; this.setStat(key, 'time', formatTime(s.elapsedS)); }
    if (p.rSeed !== s.seedLabel) { p.rSeed = s.seedLabel; this.setStat(key, 'seed', s.seedLabel); }
  }

  private fillBriefing(s: HudState): void {
    const text = `LEVEL ${s.level} · SEED ${s.seedLabel}`;
    if (this.prev.brief === text) return;
    this.prev.brief = text;
    this.briefingFoot.textContent = text;
  }

  private fillTitle(s: HudState): void {
    const text = `BEST ${formatScore(this.resolveBest(s.score))} · LEVEL ${s.level}`;
    if (this.prev.title === text) return;
    this.prev.title = text;
    this.titleFoot.textContent = text;
  }

  /**
   * Best score. `setScreenInfo()` wins; otherwise the HUD keeps its own
   * `localStorage` record so the end screen always has something to show.
   */
  private resolveBest(current: number): number {
    if (this.info.bestScore !== undefined) return this.info.bestScore;
    let stored = 0;
    try {
      const raw = window.localStorage.getItem(BEST_SCORE_KEY);
      const v = raw === null ? 0 : Number(raw);
      if (Number.isFinite(v) && v > 0) stored = v;
    } catch {
      // Storage unavailable (private mode / sandboxed frame) — fall through.
    }
    const best = Math.max(stored, current);
    if (best > stored) {
      try {
        window.localStorage.setItem(BEST_SCORE_KEY, String(best));
      } catch {
        // Non-fatal: the score still shows for this session.
      }
    }
    return best;
  }

  private setStat(key: ScreenKey, id: string, value: string): void {
    const node = this.stats.get(key)?.get(id);
    if (node && node.textContent !== value) node.textContent = value;
  }

  private setToggle(key: ToggleKey, on: boolean): void {
    const btn = this.toggles.get(key);
    if (!btn) return;
    btn.dataset['on'] = on ? '1' : '0';
    const label = btn.querySelector('b');
    if (label) label.textContent = on ? 'ON' : 'OFF';
  }

  // =========================================================================
  // Update — full-playfield effects
  // =========================================================================

  private syncFx(s: HudState): void {
    const p = this.prev;
    const v = q(clamp01(s.vignette), 0.02);
    if (p.vignette !== v) { p.vignette = v; this.frame.style.setProperty('--vignette', v.toFixed(2)); }
    const f = q(clamp01(s.damageFlash), 0.02);
    if (p.flash !== f) { p.flash = f; this.frame.style.setProperty('--flash', f.toFixed(2)); }
    const a = q(clamp01(s.aberration), 0.05);
    if (p.ab !== a) { p.ab = a; this.frame.style.setProperty('--ab', a.toFixed(2)); }
    if (!s.boss && p.danger !== 0) {
      p.danger = 0;
      this.frame.style.setProperty('--boss-danger', '0');
    }
  }

  // =========================================================================
  // Update — play chrome
  // =========================================================================

  private syncChrome(s: HudState): void {
    const p = this.prev;

    // --- score / multiplier / combo ---------------------------------------
    if (p.score !== s.score) {
      p.score = s.score;
      this.scoreEl.textContent = formatScore(s.score);
    }
    if (p.mult !== s.multiplier) {
      p.mult = s.multiplier;
      this.multEl.textContent = `x${s.multiplier}`;
      this.pulse(this.multEl, 'is-pulse');
    }
    if (p.high !== s.highMultiplier) {
      if (s.highMultiplier > p.high) this.pulse(this.scoreEl, 'is-gold');
      p.high = s.highMultiplier;
    }
    const hot = s.multiplier > 1 && s.multiplier >= s.highMultiplier;
    if (p.hot !== hot) {
      p.hot = hot;
      this.multEl.classList.toggle('is-hot', hot);
    }

    if (p.combo !== s.combo) {
      if (s.combo > (p.combo || 0)) this.pulse(this.comboEl, 'is-pop');
      p.combo = s.combo;
      this.comboCount.textContent = `${s.combo}`;
    }
    const comboOn = s.combo > 1;
    if (p.comboOn !== comboOn) {
      p.comboOn = comboOn;
      this.comboEl.classList.toggle('is-on', comboOn);
    }
    if (comboOn) {
      const t = q(clamp01(s.comboTimer01), 0.02);
      if (p.comboT !== t) {
        p.comboT = t;
        this.frame.style.setProperty('--combo', t.toFixed(2));
      }
    }

    // --- run info ----------------------------------------------------------
    if (p.level !== s.level) { p.level = s.level; this.levelEl.textContent = `LEVEL ${s.level}`; }
    if (p.seed !== s.seedLabel) { p.seed = s.seedLabel; this.seedEl.textContent = `SEED ${s.seedLabel}`; }
    const time = formatTime(s.elapsedS);
    if (p.time !== time) { p.time = time; this.timeEl.textContent = time; }

    // --- vitals ------------------------------------------------------------
    const hpMax = s.hpMax > 0 ? s.hpMax : 1;
    const hp01 = clamp01(s.hp / hpMax);
    const cells = Math.max(1, Math.min(MAX_CELLS, Math.round(s.hpSegments) || 10));
    if (p.hp !== s.hp || p.hpMax !== s.hpMax || p.cells !== cells) {
      const dropped = s.hp < (p.hp || 0);
      p.hp = s.hp;
      p.hpMax = s.hpMax;
      p.cells = cells;
      this.fillHp(cells, hp01);
      if (dropped) this.pulse(this.hpEl, 'is-hit');
    }
    const low = hp01 < 0.3;
    if (p.hpLow !== low) { p.hpLow = low; this.hpEl.classList.toggle('is-low', low); }

    if (p.lives !== s.lives) { p.lives = s.lives; this.fillGlyphs(this.livesEl, s.lives, s.lives + 1, false); }
    if (p.bombs !== s.bombs || p.bombsMax !== s.bombsMax) {
      p.bombs = s.bombs;
      p.bombsMax = s.bombsMax;
      this.fillGlyphs(this.bombsEl, s.bombs, s.bombsMax, true);
    }

    // --- weapon cluster ----------------------------------------------------
    if (p.tier !== s.weaponTier) {
      p.tier = s.weaponTier;
      const label = ROMAN[s.weaponTier] ?? 'I';
      const b = this.tierEl.querySelector('b');
      if (b && b.textContent !== label) b.textContent = label;
    }
    const ammoOn = s.ammoMax > 0;
    if (p.ammoOn !== ammoOn) {
      p.ammoOn = ammoOn;
      this.ammo.row.style.display = ammoOn ? '' : 'none';
    }
    if (ammoOn) {
      const ratio = q(clamp01(s.ammo / s.ammoMax), 0.01);
      if (p.ammo !== ratio || p.ammoMax !== s.ammoMax) {
        p.ammo = ratio;
        p.ammoMax = s.ammoMax;
        this.setMeter(this.ammo, ratio);
        this.setText(this.ammo.value, `${Math.max(0, Math.round(s.ammo))}/${s.ammoMax}`);
      }
    }
    const laser = q(clamp01(s.laserCharge), 0.01);
    if (p.laser !== laser) {
      p.laser = laser;
      this.setMeter(this.laser, laser);
      this.setText(this.laser.value, pct(laser));
    }
    const dash = q(unit(s.dashHeat), 0.01);
    if (p.dash !== dash) { p.dash = dash; this.setMeter(this.dash, dash); }
    if (p.dashReady !== s.dashReady) {
      p.dashReady = s.dashReady;
      this.dash.row.classList.toggle('is-over', !s.dashReady);
      this.dash.row.classList.toggle('is-ready', s.dashReady);
      this.overheatEl.classList.toggle('is-on', !s.dashReady);
    }

    // --- boss danger tint --------------------------------------------------
    if (s.boss) {
      const danger = q(0.2 + (1 - clamp01(s.boss.hp01)) * 0.8, 0.02);
      if (p.danger !== danger) { p.danger = danger; this.frame.style.setProperty('--boss-danger', danger.toFixed(2)); }
    }
  }

  private fillHp(cells: number, hp01: number): void {
    if (this.hpCells.length !== cells) {
      this.hpEl.replaceChildren();
      this.hpCells = [];
      for (let i = 0; i < cells; i++) this.hpCells.push(mk('div', 'vh-hud__hp-cell', this.hpEl));
    }
    const filled = Math.ceil(hp01 * cells - 1e-6);
    for (let i = 0; i < cells; i++) this.hpCells[i].classList.toggle('is-full', i < filled);
    this.frame.style.setProperty('--hp', hp01.toFixed(3));
  }

  /** Renders `total` glyph slots, the first `lit` of them lit and the rest dimmed. */
  private fillGlyphs(host: HTMLElement, litN: number, totalN: number, diamond: boolean): void {
    const lit = Math.max(0, Math.min(MAX_GLYPHS, Math.round(litN)));
    const total = Math.max(lit, Math.min(MAX_GLYPHS, Math.round(totalN)));
    while (host.childElementCount < total) {
      mk('i', diamond ? 'vh-hud__bomb' : 'vh-hud__ship', host);
    }
    while (host.childElementCount > total) host.lastElementChild?.remove();
    const base = diamond ? 'vh-hud__bomb' : 'vh-hud__ship';
    for (let i = 0; i < total; i++) {
      const node = host.children[i] as HTMLElement;
      const cls = i < lit ? base : `${base} is-lost`;
      if (node.className !== cls) node.className = cls;
    }
  }

  private setMeter(meter: MeterRefs, ratio: number): void {
    // The fill bar was resolved when the meter was built: looking it up in
    // the DOM on every write is a query per frame for the dash meter, which
    // changes on every frame while it is cooling.
    meter.fill.style.width = `${(ratio * 100).toFixed(1)}%`;
  }

  private setText(node: HTMLElement, text: string): void {
    if (node.textContent !== text) node.textContent = text;
  }

  // =========================================================================
  // Update — boss bar
  // =========================================================================

  private syncBoss(s: HudState): void {
    const p = this.prev;
    const b = s.boss;
    if (p.bossOn !== (b !== null)) {
      p.bossOn = b !== null;
      if (b) {
        this.bossEl.classList.remove('is-on');
        void this.bossEl.offsetWidth; // force reflow so the entry animation restarts
        this.bossEl.classList.add('is-on');
      } else {
        this.bossEl.classList.remove('is-on');
      }
    }
    if (!b) return;

    if (p.bossId !== b.id) { p.bossId = b.id; this.bossName.textContent = b.name; }
    if (p.bossSub !== b.subtitle) { p.bossSub = b.subtitle; this.bossSub.textContent = b.subtitle; }
    const phaseText = `PHASE ${b.phase}/${b.maxPhase}`;
    if (p.bossPhase !== phaseText) { p.bossPhase = phaseText; this.bossPhase.textContent = phaseText; }

    const accent = rgbTriplet(b.accent);
    if (p.bossAccent !== accent) {
      p.bossAccent = accent;
      this.bossName.style.color = css(b.accent);
      this.bossName.style.textShadow = `0 0 1cqw rgb(${accent} / 0.6)`;
    }

    const want = Math.max(1, Math.min(MAX_CELLS, Math.round(b.segments) || 20));
    if (p.bossCells !== want) {
      p.bossCells = want;
      p.bossHp = NaN;
      this.bossBar.replaceChildren();
      this.bossCells = [];
      for (let i = 0; i < want; i++) this.bossCells.push(mk('div', 'vh-hud__boss-cell', this.bossBar));
    }
    const filled = Math.ceil(clamp01(b.hp01) * want - 1e-6);
    if (p.bossHp !== filled) {
      p.bossHp = filled;
      for (let i = 0; i < want; i++) this.bossCells[i].classList.toggle('is-full', i < filled);
      this.frame.style.setProperty('--boss-hp', clamp01(b.hp01).toFixed(3));
    }
  }

  // =========================================================================
  // Update — popups (pooled)
  // =========================================================================

  private acquirePopup(id: number): PopupSlot {
    const live = this.popupLive.get(id);
    if (live) return live;
    const slot = this.popupFree.pop() ?? this.makePopupSlot();
    this.popupLive.set(id, slot);
    return slot;
  }

  private makePopupSlot(): PopupSlot {
    const node = mk('div', 'vh-hud__popup', this.popupLayer);
    return { node, gen: 0, text: '', color: '', x: NaN, y: NaN, a: NaN, size: NaN };
  }

  private syncPopups(list: readonly HudPopup[]): void {
    this.gen++;
    const n = Math.min(list.length, MAX_POPUPS);
    const first = list.length - n; // over budget: keep the newest
    for (let i = 0; i < n; i++) {
      const p = list[first + i];
      const slot = this.acquirePopup(p.id);
      slot.gen = this.gen;

      if (slot.text !== p.text) {
        slot.text = p.text;
        slot.node.textContent = p.text;
      }
      const col = css(p.color);
      if (slot.color !== col) {
        slot.color = col;
        slot.node.style.color = col;
      }
      // nx/ny are playfield fractions, so they drive left/top (containing block
      // = the frame); the transform only adds centring and the rise.
      const x = q(clamp01(p.nx) * 100, 0.1);
      const y = q(clamp01(p.ny) * 100, 0.1);
      const a = q(clamp01(p.life01), 0.02);
      const size = q(
        Math.min(POPUP_MAX_PX, Math.max(POPUP_MIN_PX, (p.size * this.playW) / POPUP_REF_W)),
        0.5,
      );
      if (slot.x !== x) { slot.x = x; slot.node.style.left = `${x.toFixed(1)}%`; }
      if (slot.y !== y) { slot.y = y; slot.node.style.top = `${y.toFixed(1)}%`; }
      if (slot.a !== a) {
        slot.a = a;
        slot.node.style.opacity = a.toFixed(2);
        slot.node.style.transform = `translate(-50%, -50%) translateY(${(-(1 - a) * POP_LIFT_PX).toFixed(1)}px)`;
      }
      if (slot.size !== size) { slot.size = size; slot.node.style.fontSize = `${size.toFixed(1)}px`; }
    }

    // Recycle anything the loop dropped this frame.
    for (const [id, slot] of this.popupLive) {
      if (slot.gen === this.gen) continue;
      slot.node.style.opacity = '0';
      this.popupLive.delete(id);
      this.popupFree.push(slot);
    }
  }

  // =========================================================================
  // Update — banner, toasts, powerup chip
  // =========================================================================

  private syncFeedback(s: HudState): void {
    // Banner: hold for a fixed time, then self-dismiss until the text changes.
    const bannerKey = s.banner ? `${s.banner}|${s.bannerSub ?? ''}` : '';
    if (bannerKey !== this.bannerKey) {
      this.bannerKey = bannerKey;
      if (bannerKey === '') {
        this.bannerOn = false;
        this.bannerT = 0;
        this.bannerEl.classList.remove('is-on');
      } else {
        this.bannerText.textContent = s.banner ?? '';
        this.bannerSub.textContent = s.bannerSub ?? '';
        this.bannerSub.style.display = s.bannerSub ? '' : 'none';
        this.bannerEl.dataset['kind'] = s.bannerKind;
        this.bannerOn = true;
        this.bannerT = BANNER_HOLD_S;
        this.bannerEl.classList.remove('is-on');
        void this.bannerEl.offsetWidth;
        this.bannerEl.classList.add('is-on');
      }
    }

    // Powerup chip: same pattern, auto-dismisses if the loop never clears it.
    const pu = s.powerupToast;
    const powerupKey = pu ? `${pu.kind}|${pu.label}` : '';
    if (powerupKey !== this.powerupKey) {
      this.powerupKey = powerupKey;
      if (pu) {
        this.powerupText.textContent = pu.label;
        this.powerupSub.textContent = pu.kind.toUpperCase();
        this.powerupEl.dataset['kind'] = pu.kind === 'hp' || pu.kind === 'points' ? 'good' : 'info';
        this.powerupOn = true;
        this.powerupT = POWERUP_HOLD_S;
        this.powerupEl.classList.remove('is-on');
        void this.powerupEl.offsetWidth;
        this.powerupEl.classList.add('is-on');
      } else {
        this.powerupOn = false;
        this.powerupT = 0;
        this.powerupEl.classList.remove('is-on');
      }
    }

    for (const t of this.toasts) {
      const on = t.ttl > 0;
      if (t.on === on) continue;
      t.on = on;
      t.node.classList.toggle('is-on', on);
      if (on) {
        t.node.dataset['kind'] = t.kind;
        t.label.textContent = t.text;
        t.sub.textContent = t.subText;
        t.sub.style.display = t.subText ? '' : 'none';
      }
    }
  }

  // =========================================================================
  // Input
  // =========================================================================

  private readonly onKeyDown = (e: KeyboardEvent): void => {
    const a = this.actions;
    if (!a) return;
    const phase = this.phase;
    const key = e.key;
    const enter = key === 'Enter' || key === 'NumpadEnter';

    if (enter || (key === ' ' && phase === 'TITLE')) {
      if (phase === 'TITLE' || phase === 'BRIEFING') { e.preventDefault(); a.start(); }
      else if (phase === 'PAUSED') { e.preventDefault(); a.resume(); }
      else if (phase === 'GAME_OVER' || phase === 'VICTORY') { e.preventDefault(); a.restart(); }
      return;
    }

    if (key === 'Escape' || key === 'p' || key === 'P') {
      if (phase === 'PLAYING' || phase === 'BOSS_INTRO' || phase === 'BOSS_FIGHT') {
        e.preventDefault();
        a.pause();
      } else if (phase === 'PAUSED') {
        e.preventDefault();
        a.resume();
      } else if (phase === 'GAME_OVER' || phase === 'VICTORY' || phase === 'BRIEFING') {
        e.preventDefault();
        a.quitToTitle();
      }
      return;
    }

    if (key === 'r' || key === 'R') {
      if (phase === 'PAUSED' || phase === 'GAME_OVER' || phase === 'VICTORY') {
        e.preventDefault();
        a.restart();
      }
      return;
    }

    if (key === 'q' || key === 'Q') {
      if (phase === 'PAUSED' || phase === 'GAME_OVER' || phase === 'VICTORY' || phase === 'BRIEFING') {
        e.preventDefault();
        a.quitToTitle();
      }
      return;
    }

    if (e.repeat) return;

    if (key === 'm' || key === 'M') { e.preventDefault(); a.toggleMute(); return; }
    if (key === 'f' || key === 'F') { e.preventDefault(); a.togglePostFx(); return; }
    if (key === 'c' || key === 'C') {
      e.preventDefault();
      this.element.classList.toggle('vh-hud--no-scan');
    }
  };

  private readonly onClickMute = (): void => {
    this.actions?.toggleMute();
  };

  private readonly onClickPostFx = (): void => {
    this.actions?.togglePostFx();
  };
}
