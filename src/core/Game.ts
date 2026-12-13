/**
 * VOID HUNTER 3D — game orchestrator.
 *
 * Owns the renderer, the scene graph, the simulation and every presentation
 * system, and drives the frame loop. The division of labour is deliberate:
 *
 *   World        -> pure rules, plain data, emits SimEvents
 *   Game         -> turns those events into sound, particles and HUD state
 *   FieldRenderer-> draws the simulation state, decides nothing
 *
 * The canvas is a PORTRAIT box centred in the viewport (9:16), which is what
 * the HUD frames and what the simulation's coordinate system assumes.
 */
import * as THREE from 'three';
import { World, type SimEvent, type WorldHooks } from '../sim/World';
import { Input } from './Input';
import { Rng } from './rng';
import { THEME_NAMES, getTheme, type ThemeName } from './palette';
import { CameraRig } from '../render/CameraRig';
import { PostFX } from '../render/PostFX';
import { FieldRenderer } from '../render/FieldRenderer';
import { Backdrop } from '../world/Backdrop';
import { ParticleSystem } from '../fx/ParticleSystem';
import { DebrisField } from '../fx/Debris';
import { ShockwavePool } from '../fx/Shockwave';
import { ExplosionSprites } from '../fx/ExplosionSprites';
import { TronTrail } from '../fx/Trail';
import {
  ambientDust,
  bossDeath,
  bombBlast,
  dashStreak,
  electric,
  engineExhaust,
  explode,
  goldRing,
  hullHit,
  impact,
  laserSparks,
  missileLaunch,
  muzzle,
  playerDeath,
  powerup,
  wake,
  type FxContext,
} from '../fx/Emitters';
import { synth } from '../audio/Synth';
import { Hud } from '../ui/Hud';
import { makeHudState, type HudState, type HudPopup } from '../ui/hudTypes';
import { BOSS_CONFIGS, type GamePhase, type PowerupKind } from '../sim/types';
import {
  PLAYER_HP_MAX,
  PLAYER_HP_SEGMENTS,
  PLAYER_BOMBS_MAX,
  PLAYER_SPEED,
  DT_CLAMP,
  FIXED_DT,
  PLAY_HALF_W,
  PLAY_HALF_H,
} from './settings';
import type { PlayerChassis } from '../render/geometry/Hulls';

const ASPECT = 9 / 16;

/** How much one click on a volume control moves the level. */
const VOLUME_STEP = 0.05;

/** Where the three volume levels are persisted. */
const VOLUME_KEY = 'vh3d.volumes';

/**
 * The phases where the OS cursor has to STAY visible.
 *
 * The spatial crosshair takes over while the ship is being aimed, so the OS
 * cursor is hidden in every other phase — but these screens have buttons to
 * click (title, pause, results), and a cursor you cannot see is a button you
 * cannot hit.
 *
 * This is NOT the same set as `pointerOwned` (see below): `pointerOwned`
 * answers "is the world alive and is the pointer the player's?" (it includes
 * BRIEFING, where the ship keeps pointing at the mouse), while `MENU_PHASES`
 * answers "does the OS cursor have to be seen?". They overlap in the playing
 * phases and differ in BRIEFING on purpose — do not merge them.
 */
const MENU_PHASES: ReadonlySet<GamePhase> = new Set<GamePhase>([
  'BOOT',
  'TITLE',
  'BRIEFING',
  'PAUSED',
  'GAME_OVER',
  'VICTORY',
]);

/**
 * Fails to compile when a phase is added and not classified: a new phase would
 * otherwise silently inherit the cursor behaviour of the phase it was copied
 * from.
 *
 * Exported so the compiler does not read it as an unused local: the type only
 * has to EXIST and resolve to `never`.
 */
export type _EveryPhaseClassified = AssertNever<
  Exclude<
    GamePhase,
    | 'PLAYING'
    | 'BOSS_INTRO'
    | 'BOSS_FIGHT'
    | 'BOSS_DEATH'
    | 'LEVEL_CLEAR'
    | 'PLAYER_DEATH'
    | 'BOOT'
    | 'TITLE'
    | 'BRIEFING'
    | 'PAUSED'
    | 'GAME_OVER'
    | 'VICTORY'
  >
>;

/** Compile-time helper: `T` must be `never` for the type to be valid. */
type AssertNever<T extends never> = T;

export class Game {
  readonly canvas: HTMLCanvasElement;

  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private rig: CameraRig;
  private postfx: PostFX;
  private backdrop: Backdrop;
  private field: FieldRenderer;
  private particles: ParticleSystem;
  private debris: DebrisField;
  private shock: ShockwavePool;
  private boom: ExplosionSprites;
  private trail: TronTrail;

  private world: World;
  private input = new Input();
  private hud: Hud;
  private hudState: HudState = makeHudState();

  private theme: ThemeName = 'blue_void';
  private chassis: PlayerChassis = 'arwing';
  private seed = 20260825;

  private running = false;
  /** True while the OS cursor is hidden (the ship is being aimed). */
  private cursorHidden = false;
  private lastTime = 0;
  private accum = 0;
  private clockT = 0;
  private frame = 0;

  // FPS tracking
  private fpsSmooth = 60;
  private lowFpsFrames = 0;
  private postFxEnabled = true;

  // FX scratch
  private _v = new THREE.Vector3();
  private _v2 = new THREE.Vector3();
  private _target = new THREE.Vector3();
  /** Pointer projected onto the play plane, for aiming. Separate from `_target`. */
  private _aim = new THREE.Vector3();
  /** Scratch for debug probes; never read by the simulation. */
  private _dbg = new THREE.Vector3();
  /** Pointer projected onto the play plane, for the crosshair. */
  private _cross = new THREE.Vector3();
  /** Cached theme accent, refreshed on theme change — avoids per-frame allocation. */
  private accent = new THREE.Color(0.31, 0.78, 1);
  private engineCd = 0;
  private trailCd = 0;
  private dustCd = 0;
  private popupId = 1;
  private ctx: FxContext;

  private best = 0;
  private disposers: (() => void)[] = [];

  constructor(container: HTMLElement) {
    this.canvas = document.createElement('canvas');
    this.canvas.id = 'vh-canvas';
    this.canvas.className = 'vh-canvas';
    container.appendChild(this.canvas);

    // ---- Renderer.
    // `?capture=1` keeps the drawing buffer so external tooling can read
    // pixels back; it costs a little performance, so it is opt-in only.
    const capture = new URLSearchParams(location.search).has('capture');
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
      stencil: false,
      preserveDrawingBuffer: capture,
    });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.setClearColor(0x000000, 1);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    const size = this.computeSize();
    this.renderer.setSize(size.w, size.h, false);

    // ---- Camera.
    this.rig = new CameraRig(ASPECT);

    // ---- Scene contents.
    // NOTE: pass a bound closure, not `rng.next` — Rng.next reads `this.s`,
    // and a detached method reference would run with `this === undefined`.
    const backdropRng = new Rng(this.seed);
    this.backdrop = new Backdrop(
      this.theme,
      () => backdropRng.next(),
      this.renderer.getPixelRatio(),
    );
    this.scene.add(this.backdrop.group);

    this.particles = new ParticleSystem(this.renderer.getPixelRatio(), 16000, 4000);
    this.scene.add(this.particles.group);

    this.debris = new DebrisField(240, accentRgb(this.theme));
    this.scene.add(this.debris.group);

    this.shock = new ShockwavePool(20);
    this.scene.add(this.shock.group);

    this.boom = new ExplosionSprites(96);
    this.scene.add(this.boom.group);

    this.trail = new TronTrail({ color: new THREE.Color(...accentRgb(this.theme)) });
    this.scene.add(this.trail.mesh);

    this.field = new FieldRenderer(this.theme, this.chassis);
    this.scene.add(this.field.group);

    // ---- Post.
    this.postfx = new PostFX({
      renderer: this.renderer,
      scene: this.scene,
      camera: this.rig.camera,
      width: size.w,
      height: size.h,
      theme: this.theme,
      bloomStrength: 0.9,
    });

    this.ctx = { ps: this.particles, boom: this.boom };
    this.accent.setRGB(...accentRgb(this.theme));
    const bg0 = getTheme(this.theme).bg;
    this.particles.setFog(
      new THREE.Color(bg0[0] / 255, bg0[1] / 255, bg0[2] / 255),
      40,
      120,
    );
    this.world = new World(this.seed);
    this.hud = new Hud();

    this.best = this.loadBest();
    this.loadVolumes();
    // Paint the restored levels into the HUD straight away: the pause screen
    // must never show the defaults while the player has other levels saved.
    this.hud.setVolumes({
      music: synth.musicVolume,
      sfx: synth.sfxVolume,
      master: synth.masterVolume,
    });
    this.bindUi();
    this.bindLifecycle();

    this.resize();
    this.rig.snapTo({ x: 0, y: -9, vx: 0, vy: 0, boosting: false });
    this.setPhase('TITLE');
  }

  // -------------------------------------------------------------------------
  // Lifecycle
  // -------------------------------------------------------------------------

  async start(): Promise<void> {
    this.running = true;
    this.lastTime = performance.now() / 1000;
    this.hud.bind({
      // The Enter key reaches both this class's key handler and the HUD's, so
      // every screen action has to be idempotent: the second one must not
      // start a second run or undo the first.
      start: () => {
        if (this.phase === 'TITLE') this.startRun();
      },
      pause: () => this.pause(),
      resume: () => this.resume(),
      restart: () => {
        // A run is already starting (the Enter key): do not start a second.
        if (this.phase === 'BRIEFING') return;
        this.startRun();
      },
      quitToTitle: () => this.setPhase('TITLE'),
      toggleMute: () => {
        synth.toggleMute();
        this.hud.setScreenInfo({ muted: synth.muted, postFx: this.postFxEnabled });
      },
      togglePostFx: () => {
        this.postFxEnabled = !this.postFxEnabled;
        this.postfx.setEnabled(this.postFxEnabled);
        this.hud.setScreenInfo({ muted: synth.muted, postFx: this.postFxEnabled });
      },
      adjustVolume: (which, dir) => this.adjustVolume(which, dir),
    });
    requestAnimationFrame(this.loop);
  }

  private loop = (nowMs: number): void => {
    if (!this.running) return;
    requestAnimationFrame(this.loop);

    const now = nowMs / 1000;
    let dt = now - this.lastTime;
    this.lastTime = now;
    if (!Number.isFinite(dt) || dt < 0) dt = 0;
    dt = Math.min(dt, DT_CLAMP);

    this.fpsSmooth += (1 / Math.max(dt, 1e-4) - this.fpsSmooth) * 0.06;
    this.autoQuality(dt);

    this.step(dt);
  };

  /**
   * Phases where the world is live and the pointer is the player's. The
   * player keeps control through the boss entrance — losing the mouse for a
   * second right when a boss appears is the worst possible moment to take it
   * away.
   */
  private get pointerOwned(): boolean {
    return (
      this.phase === 'PLAYING' ||
      this.phase === 'BRIEFING' ||
      this.phase === 'BOSS_INTRO' ||
      this.phase === 'BOSS_FIGHT' ||
      this.phase === 'BOSS_DEATH'
    );
  }

  /** Fixed-timestep simulation with a render-rate catch-up cap. */
  private step(dt: number): void {
    this.accum += dt;
    let steps = 0;
    while (this.accum >= FIXED_DT && steps < 5) {
      this.tick(FIXED_DT);
      this.accum -= FIXED_DT;
      steps++;
    }
    if (steps >= 5) this.accum = 0;

    this.clockT += dt;
    this.render(dt);
  }

  private tick(dt: number): void {
    const p = this.world.player;

    // ---- Input -> world.
    const hooks: WorldHooks = {
      input: {
        moveTarget: this.pointerOwned
          ? this.input.movementTarget(this.rig.camera, this._target)
          : null,
        // The nose and every shot follow the pointer even when the ship itself
        // is being steered with WASD, so keyboard players still get to aim.
        aimPoint:
          this.pointerOwned && this.input.pointer.active
            ? this.input.pointerToWorld(this.rig.camera, this._aim)
            : null,
        axis: this.input.axis(),
        firing: this.input.firing,
        autoFire: this.input.pointer.down && this.input.pointer.active,
        laserHeld: this.input.laserHeld,
        dash: this.input.consumeDash(),
        propulsion: this.input.isBoosting,
        bomb: this.input.wasPressed('b') || this.input.wasPressed(' '),
        missile: this.input.wasPressed('m'),
      },
    };

    this.world.update(dt, hooks);

    // The World owns the gameplay phases (PLAYING / BOSS_* / PLAYER_DEATH /
    // VICTORY). Mirror them so the HUD, input gating and camera never
    // disagree with the simulation. TITLE / PAUSED / GAME_OVER stay ours.
    if (
      this.phase === 'PLAYING' ||
      this.phase === 'BRIEFING' ||
      this.phase === 'BOSS_INTRO' ||
      this.phase === 'BOSS_FIGHT' ||
      this.phase === 'BOSS_DEATH' ||
      this.phase === 'PLAYER_DEATH'
    ) {
      this.phase = this.world.phase;
      this.hudState.phase = this.phase;
    }

    // ---- Camera trauma mirrors the world's.
    this.rig.addTrauma(this.world.trauma * 0.6);
    // Pull BACK during a boss fight so the ship and the boss share the frame.
    // Boss at +9.5 and a player hugging the bottom edge at -13.9 span ~23
    // units, so the camera needs ~16 units of half-field; 8 units of dolly is
    // what buys it without pushing the boss off the top of the screen.
    const bossOn = this.world.boss.active && this.world.boss.entrance > 0.35;
    this.rig.setDolly(bossOn ? 8 : 0);

    this.rig.update(dt, {
      x: p.x,
      y: p.y,
      vx: p.vx,
      vy: p.vy,
      boosting: p.dashing || p.boosting,
      focusY: bossOn ? this.world.boss.y : undefined,
    });

    this.consumeEvents();
    this.input.endFrame();
  }

  private render(dt: number): void {
    const t = this.clockT;
    this.syncCursorVisibility();

    // The camera moved during the sim step, but its world matrix is only
    // refreshed by the renderer at draw time. Refresh it here so the pointer
    // is projected with the camera that is actually on screen — otherwise the
    // crosshair sits one camera-move behind the cursor.
    this.rig.camera.updateMatrixWorld();

    // The crosshair follows the pointer in EVERY phase, including the menus:
    // it is a pointer indicator, not a gameplay element. That is why it is
    // projected here instead of reusing the phase-gated aimPoint.
    if (this.input.pointer.active) {
      this.input.pointerToWorld(this.rig.camera, this._cross);
      this.field.setCrosshair(this._cross.x, this._cross.y, true);
    } else {
      this.field.setCrosshair(0, 0, false);
    }

    this.particles.setTime(t);
    this.particles.flush();
    this.shock.update(dt);
    this.boom.update(dt, t);
    this.debris.update(dt, t);
    this.trail.update(dt, t);
    this.postfx.update(dt, t);

    const scroll = 7 + (this.world.player.boosting ? 12 : 0);
    this.backdrop.update(dt, t, scroll);

    this.field.syncPlayer(this.world, dt, t);
    this.field.syncEnemies(this.world, dt, t);
    this.field.syncBoss(this.world, dt, t);
    this.field.syncBullets(this.world);
    this.field.syncPowerups(this.world, dt, t);
    this.field.syncLaser(this.world, t);

    this.emitAmbient(dt, t);
    this.syncHud(dt);

    this.postfx.render(dt);
    this.frame++;
  }

  /**
   * Hide the OS cursor while the ship is being aimed, and show the spatial
   * crosshair instead. The class is only touched on change — writing
   * `style.cursor` every frame is a DOM mutation per frame for nothing.
   *
   * The pause screen has to bring the OS cursor back: the volume buttons are
   * right there, and a cursor you cannot see is a button you cannot hit.
   */
  private syncCursorVisibility(): void {
    const want = this.input.pointer.active && !MENU_PHASES.has(this.phase);
    if (want === this.cursorHidden) return;
    this.cursorHidden = want;
    document.body.classList.toggle('vh-cursor-hidden', want);
  }

  // -------------------------------------------------------------------------
  // Events -> sound + FX
  // -------------------------------------------------------------------------

  private consumeEvents(): void {
    const evs = this.world.events;
    for (let i = 0; i < evs.length; i++) {
      this.handleEvent(evs[i]);
    }
    evs.length = 0;
  }

  private handleEvent(e: SimEvent): void {
    switch (e.t) {
      case 'shoot':
        synth.play(e.tier === 3 ? 'shoot_l3' : e.tier === 2 ? 'shoot_l2' : 'shoot_l1');
        this.muzzleFx();
        break;
      case 'laserStart':
        synth.play('laser_start');
        break;
      case 'laserStop':
        synth.play('laser_loop_stop');
        break;
      case 'impact':
        synth.play('laser_tick');
        laserSparks(this.ctx, e.x, e.y, 1);
        break;
      case 'enemyHit':
        hullHit(this.ctx, e.x, e.y, 1, new THREE.Color(0.4, 0.85, 1));
        impact(this.ctx, e.x, e.y, 1);
        this.rig.addTrauma(0.02);
        break;
      case 'enemyKilled': {
        synth.play('explode_small');
        const col = new THREE.Color(e.color ? e.color[0] / 255 : 1, e.color ? e.color[1] / 255 : 0.7, e.color ? e.color[2] / 255 : 0.3);
        explode(this.ctx, { x: e.x, y: e.y, scale: 0.9, color: col });
        this.debris.burst(e.x, e.y, 1, 5, { color: col, speed: 6, scale: 0.22 });
        this.shock.spawn({ x: e.x, y: e.y, radius: 2.2, color: col, life: 0.3 });
        this.pushPopup(e.x, e.y, `+${e.score}`, [255, 200, 80]);
        break;
      }
      case 'explode': {
        if (e.big) synth.play('explode_large');
        else synth.play('explode_medium');
        const col = new THREE.Color(...(e.color ? [e.color[0] / 255, e.color[1] / 255, e.color[2] / 255] as [number, number, number] : [1, 0.7, 0.3]));
        explode(this.ctx, { x: e.x, y: e.y, scale: e.scale, color: col, ring: e.big });
        this.debris.burst(e.x, e.y, 1, e.big ? 22 : 8, { color: col, speed: 5 + e.scale, scale: 0.26 * Math.min(2, e.scale) });
        if (e.big) {
          // Ring radius is in world units and the playfield is only 30 tall, so
          // it has to stay hard-capped: a boss death (scale 7) would otherwise
          // throw a 25-unit ring that covers the entire viewport in white.
          const ring = Math.min(9, 2.2 + e.scale * 0.9);
          this.shock.spawn({ x: e.x, y: e.y, radius: ring, color: col, life: 0.7, thickness: 0.1, disc: 0.3 });
          this.postfx.flash(0.32);
          this.rig.kickFov(7);
        }
        break;
      }
      case 'playerHit':
        synth.play('hit_player');
        explode(this.ctx, { x: e.x, y: e.y, scale: 1.3, color: new THREE.Color(1, 0.3, 0.25) });
        this.postfx.setDamage(1);
        this.rig.kickFov(4);
        break;
      case 'playerDeath':
        synth.play('explode_large');
        playerDeath(this.ctx, e.x, e.y);
        this.postfx.flash(0.45);
        this.postfx.setDesat(0.5);
        this.rig.kickFov(9);
        break;
      case 'powerup':
        synth.play(e.kind === 'ring' ? 'gold_ring' : 'powerup');
        powerup(this.ctx, e.x, e.y, new THREE.Color(1, 0.85, 0.35));
        if (e.kind === 'ring') goldRing(this.ctx, e.x, e.y);
        this.hud.toast(POWERUP_LABEL[e.kind], '', 'good');
        break;
      case 'dash':
        synth.play('dash');
        dashStreak(this.ctx, e.x, e.y);
        this.rig.kickFov(5);
        break;
      case 'overheat':
        synth.play('overheat');
        electric(this.ctx, this.world.player.x, this.world.player.y, 1.4, new THREE.Color(1, 0.6, 0.2));
        break;
      case 'bomb':
        synth.play('bomb');
        bombBlast(this.ctx, e.x, e.y, 9);
        this.rig.kickFov(12);
        this.trail.clear();
        break;
      case 'missile':
        synth.play('missile_launch');
        missileLaunch(this.ctx, e.x, e.y, this.world.player.z);
        break;
      case 'waveClear':
        synth.play('wave_clear');
        this.hud.toast(`WAVE ${e.index + 1} CLEAR`, 'SECTOR SECURED', 'good');
        break;
      case 'bossWarn':
        synth.play('boss_warn');
        synth.setBgmMode('boss');
        this.hud.toast(BOSS_CONFIGS[e.id].displayName, BOSS_CONFIGS[e.id].subtitle, 'boss');
        break;
      case 'bossPhase':
        synth.play('boss_phase');
        synth.setTempo(1 + e.phase * 0.06);
        this.hud.toast(`PHASE ${e.phase}`, BOSS_CONFIGS[e.id].displayName, 'danger');
        electric(this.ctx, this.world.boss.x, this.world.boss.y, 4, new THREE.Color(1, 0.4, 0.9));
        this.shock.spawn({ x: this.world.boss.x, y: this.world.boss.y, radius: 7, color: new THREE.Color(1, 0.4, 0.9), life: 0.6, thickness: 0.08 });
        this.rig.kickFov(8);
        break;
      case 'bossDeath': {
        synth.play('boss_death');
        // The event carries only the id; the boss is still in the world here.
        const bx = this.world.boss.x;
        const by = this.world.boss.y;
        bossDeath(this.ctx, bx, by, 6, new THREE.Color(1, 0.85, 0.35));
        this.debris.burst(bx, by, 1, 30, { color: new THREE.Color(1, 0.85, 0.35), speed: 12, scale: 0.6, life: 3 });
        this.shock.spawn({ x: bx, y: by, radius: 11, color: new THREE.Color(1, 0.85, 0.35), life: 1.1, thickness: 0.06, disc: 0.25 });
        break;
      }
      case 'chargeL2':
        synth.play('charge_l2');
        this.hud.toast('WEAPON UP', 'TIER II', 'good');
        break;
      case 'chargeL3':
        synth.play('charge_l3');
        this.hud.toast('WEAPON MAX', 'TIER III', 'good');
        break;
      case 'multMax':
        synth.play('multiplier_max');
        this.hud.toast(`x${this.world.multiplier}`, 'MAX MULTIPLIER', 'good');
        this.postfx.flash(0.25);
        break;
      case 'perfect':
        synth.play('perfect');
        break;
      case 'victory':
        synth.play('victory');
        synth.setBgmMode('victory');
        this.hud.setScreenInfo({ ...this.endStats(), bestScore: this.best });
        this.setPhase('VICTORY');
        break;
      case 'gameOver':
        synth.play('game_over');
        synth.setBgmMode('gameover');
        this.postfx.setDesat(0.85);
        this.hud.setScreenInfo({ ...this.endStats(), bestScore: this.best });
        if (this.world.stats.score > this.best) {
          this.best = this.world.stats.score;
          this.saveBest(this.best);
        }
        this.setPhase('GAME_OVER');
        break;
      case 'escaped':
        break;
    }
  }

  // -------------------------------------------------------------------------
  // Per-frame FX
  // -------------------------------------------------------------------------

  private muzzleFx(): void {
    const p = this.world.player;
    const spread = p.tier === 1 ? 1 : p.tier === 2 ? 2 : 3;
    for (let i = 0; i < spread; i++) {
      const off = spread === 1 ? 0 : (i - (spread - 1) / 2) * 0.42;
      const x = p.x + off * 0.7;
      const y = p.y + 1.0;
      muzzle(this.ctx, x, y, p.z + 0.2, 90, new THREE.Color(0.45, 0.9, 1));
    }
  }

  private emitAmbient(dt: number, t: number): void {
    const p = this.world.player;
    if (p.dead) return;

    // Engine exhaust at the real nozzle positions.
    this.engineCd -= dt;
    if (this.engineCd <= 0) {
      this.engineCd = p.boosting || p.dashing ? 0.014 : 0.03;
      const intensity = p.boosting || p.dashing ? 1.6 : p.vx !== 0 || p.vy !== 0 ? 0.8 : 0.4;
      const n = Math.max(1, this.field.playerView.engines.length);
      for (let i = 0; i < n; i++) {
        this.field.playerView.engineWorld(i, this._v);
        engineExhaust(this.ctx, this._v.x, this._v.y, this._v.z, -1.5, intensity, this.accent);
      }
      if (p.boosting) {
        this.field.playerView.engineWorld(0, this._v2);
        wake(this.ctx, this._v2.x, this._v2.y, this._v2.z);
      }
    }

    // Tron trail while propelling.
    this.trailCd -= dt;
    if (p.boosting || p.dashing) {
      this.trail.push(p.x, p.y - 1.0, p.z - 0.1, dt, true);
    } else {
      this.trail.activity = Math.max(0, this.trail.activity - dt * 2);
      if (this.trail.activity <= 0.01) this.trail.clear();
    }

    // Ambient dust drifting up the screen.
    this.dustCd -= dt;
    if (this.dustCd <= 0) {
      this.dustCd = 0.06;
      const th = getTheme(this.theme);
      ambientDust(this.ctx, (Math.random() * 2 - 1) * PLAY_HALF_W, PLAY_HALF_H + 1, 4 + Math.random() * 4, new THREE.Color(th.accent[0] / 255, th.accent[1] / 255, th.accent[2] / 255));
    }
    void t;
  }

  private pushPopup(x: number, y: number, text: string, color: [number, number, number]): void {
    this._v.set(x, y, 2).project(this.rig.camera);
    const nx = (this._v.x + 1) * 0.5;
    const ny = (1 - this._v.y) * 0.5;
    if (nx < -0.2 || nx > 1.2 || ny < -0.2 || ny > 1.2) return;
    const p: HudPopup = { id: this.popupId++, nx, ny, text, color, life01: 1, size: 1 };
    this.hudState.popups.push(p);
    if (this.hudState.popups.length > 24) this.hudState.popups.shift();
  }

  // -------------------------------------------------------------------------
  // HUD
  // -------------------------------------------------------------------------

  private syncHud(dt: number): void {
    const s = this.hudState;
    const p = this.world.player;
    const b = this.world.boss;

    s.phase = this.phase;
    s.score = Math.floor(this.world.stats.score);
    s.multiplier = this.world.multiplier;
    s.highMultiplier = this.world.stats.highMultiplier;
    s.lives = p.lives;
    s.hp = p.hp;
    s.hpMax = PLAYER_HP_MAX;
    s.hpSegments = PLAYER_HP_SEGMENTS;
    s.bombs = p.bombs;
    s.bombsMax = PLAYER_BOMBS_MAX;
    s.weaponTier = p.tier;
    s.laserCharge = p.laserActive ? 1 : 0;
    s.dashHeat = p.heat;
    s.dashReady = !p.dashLocked;
    s.level = this.world.waveNumber;
    s.seedLabel = Rng.label(this.seed);
    s.elapsedS = this.world.stats.elapsedS;
    s.enemiesRemaining = this.world.stats.enemiesRemaining;
    s.combo = this.world.comboCount;
    s.comboTimer01 = this.world.comboTimer01;

    s.boss = b.active
      ? {
          id: b.id,
          name: BOSS_CONFIGS[b.id].displayName,
          subtitle: BOSS_CONFIGS[b.id].subtitle,
          hp01: Math.max(0, b.hp / b.maxHp),
          phase: b.phase,
          maxPhase: b.maxPhase,
          segments: b.maxPhase,
          accent: BOSS_CONFIGS[b.id].colors[2],
        }
      : null;

    // Popups.
    for (let i = s.popups.length - 1; i >= 0; i--) {
      const pp = s.popups[i];
      pp.life01 -= dt * 1.6;
      pp.ny -= dt * 0.12;
      if (pp.life01 <= 0) s.popups.splice(i, 1);
    }

    // Damage vignette decays.
    s.damageFlash = Math.max(0, s.damageFlash - dt * 2.2);
    if (this.world.phase === 'PLAYER_DEATH') s.damageFlash = 1;
    // `vignette` drives the HUD's red danger wash, so it must be ZERO at rest —
    // the neutral vignette is already handled by the post grade. Feeding it a
    // constant 0.35 here paints a permanent red frame around the playfield.
    const lowHp = p.hp > 0 && p.hp <= PLAYER_HP_MAX * 0.3 ? 1 : 0;
    s.vignette = Math.min(1, Math.max(lowHp, this.world.trauma * 0.5));
    s.aberration = Math.min(1, this.world.trauma * 0.9 + (this.world.phase === 'PLAYER_DEATH' ? 0.6 : 0));
    this.postfx.setAberration(s.aberration);
    if (this.world.phase !== 'PLAYER_DEATH') this.postfx.setDamage(s.damageFlash * 0.8);
    else this.postfx.setDesat(0.5);

    this.hud.update(s, dt);
  }

  private endStats(): { accuracy01?: number; kills?: number; bestScore?: number } {
    const st = this.world.stats;
    return {
      accuracy01: st.shotsFired > 0 ? st.shotsHit / st.shotsFired : 0,
      kills: st.kills,
      bestScore: this.best,
    };
  }

  // -------------------------------------------------------------------------
  // Phase machine
  // -------------------------------------------------------------------------

  private phase: GamePhase = 'TITLE';

  private setPhase(p: GamePhase): void {
    this.phase = p;
    this.world.phase = p;
    this.hudState.phase = p;

    switch (p) {
      case 'TITLE':
        this.field.hideAll();
        this.particles.clear();
        this.debris.clear();
        this.shock.clear();
        this.boom.clear();
        this.trail.clear();
        this.postfx.setDesat(0);
        this.rig.setDolly(0);
        synth.setBgmMode('title');
        synth.startBgm();
        this.hud.setScreenInfo({ bestScore: this.best, muted: synth.muted, postFx: this.postFxEnabled });
        break;
      case 'GAME_OVER':
      case 'VICTORY':
        this.input.enabled = false;
        break;
      default:
        this.input.enabled = true;
        break;
    }
  }

  startRun(): void {
    this.seed = (this.seed * 1103515245 + 12345) % 2147483647;
    this.postfx.setDesat(0);
    this.postfx.setDamage(0);
    this.field.playerView.setOpacity(1);
    this.particles.clear();
    this.debris.clear();
    this.shock.clear();
    this.boom.clear();
    this.trail.clear();
    this.world.startRun(this.seed);
    this.hudState.popups.length = 0;
    this.setPhase('BRIEFING');
    // A short beat before the first wave, so the player can settle in.
    setTimeout(() => {
      if (this.phase === 'BRIEFING') {
        this.world.beginPlay();
        this.setPhase('PLAYING');
        synth.setBgmMode('gameplay');
      }
    }, 1200);
  }

  /**
   * Pause the game. Idempotent on purpose: the HUD's key handler and this
   * class's own handler both see the same key event, and a toggle would undo
   * itself.
   */
  pause(): void {
    if (this.phase !== 'PLAYING' && this.phase !== 'BOSS_FIGHT') return;
    // The pause screen shows the live mix, not the defaults.
    this.hud.setVolumes({
      music: synth.musicVolume,
      sfx: synth.sfxVolume,
      master: synth.masterVolume,
    });
    this.world.phase = this.phase;
    this.setPhase('PAUSED');
    synth.setLowpass(true);
    synth.stopBgm();
  }

  /** Resume the game. Idempotent, for the same reason as `pause`. */
  resume(): void {
    if (this.phase !== 'PAUSED') return;
    this.setPhase(this.world.boss.active ? 'BOSS_FIGHT' : 'PLAYING');
    synth.setLowpass(false);
    synth.startBgm();
  }

  private togglePause(): void {
    if (this.phase === 'PAUSED') this.resume();
    else this.pause();
  }

  // -------------------------------------------------------------------------
  // Input / UI binding
  // -------------------------------------------------------------------------

  private bindUi(): void {
    this.input.attach(this.canvas, this.canvas);

    const onKey = (e: KeyboardEvent) => {
      const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      if (k === 'p' || k === 'Escape') this.togglePause();
      if (k === 'Enter') {
        if (this.phase === 'TITLE' || this.phase === 'GAME_OVER' || this.phase === 'VICTORY') {
          this.startRun();
        } else if (this.phase === 'PAUSED') {
          this.togglePause();
        }
      }
      if (k === 'c') this.rotateTheme();
      if (k >= '1' && k <= '5') {
        this.chassis = (['arwing', 'vulcan', 'lance', 'wraith', 'titan'] as PlayerChassis[])[+k - 1];
        this.field.setChassis(this.chassis);
      }
    };
    window.addEventListener('keydown', onKey);
    this.disposers.push(() => window.removeEventListener('keydown', onKey));

    const onResize = () => this.resize();
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onResize);
    this.disposers.push(() => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onResize);
    });

    // Audio must be unlocked from a user gesture.
    const unlock = () => {
      void synth.unlock().then(() => {
        // Start the BGM whatever phase we are in: `setBgmMode` already chose
        // the source, and the menus need their music even when the first
        // gesture is the one that starts the run.
        synth.startBgm();
      });
    };
    window.addEventListener('pointerdown', unlock, { once: true });
    window.addEventListener('keydown', unlock, { once: true });
  }

  private bindLifecycle(): void {
    const onLost = (e: Event) => {
      e.preventDefault();
      this.running = false;
    };
    const onRestored = () => {
      this.running = true;
      this.lastTime = performance.now() / 1000;
      requestAnimationFrame(this.loop);
    };
    this.canvas.addEventListener('webglcontextlost', onLost);
    this.canvas.addEventListener('webglcontextrestored', onRestored);
    this.disposers.push(() => {
      this.canvas.removeEventListener('webglcontextlost', onLost);
      this.canvas.removeEventListener('webglcontextrestored', onRestored);
    });

    // Pause when the tab is hidden.
    const onVis = () => {
      if (document.hidden && (this.phase === 'PLAYING' || this.phase === 'BOSS_FIGHT')) {
        this.togglePause();
      }
    };
    document.addEventListener('visibilitychange', onVis);
    this.disposers.push(() => document.removeEventListener('visibilitychange', onVis));
  }

  // -------------------------------------------------------------------------
  // Sizing / quality
  // -------------------------------------------------------------------------

  private computeSize(): { w: number; h: number } {
    const availW = Math.max(320, window.innerWidth);
    const availH = Math.max(360, window.innerHeight);
    let w = availW;
    let h = w / ASPECT;
    if (h > availH) {
      h = availH;
      w = h * ASPECT;
    }
    return { w: Math.floor(w), h: Math.floor(h) };
  }

  private resize(): void {
    const { w, h } = this.computeSize();
    this.canvas.style.width = `${w}px`;
    this.canvas.style.height = `${h}px`;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.setSize(w, h, false);
    this.postfx.setSize(w, h);
    this.rig.setAspect(ASPECT);
    this.backdrop.setPixelRatio(this.renderer.getPixelRatio());
    this.particles.setPixelRatio(this.renderer.getPixelRatio());
  }

  /**
   * Drop post-processing when we are genuinely starved. This is tuned for
   * real GPUs under load, not for software rasterizers (SwiftShader/llvmpipe)
   * which will never hit 60fps — those still need ~6 seconds below the
   * threshold before we degrade, and 'F' always restores it.
   */
  private autoQuality(dt: number): void {
    if (this.fpsSmooth < 40 && this.postFxEnabled) {
      this.lowFpsFrames++;
      if (this.lowFpsFrames > 360) {
        this.postFxEnabled = false;
        this.postfx.setEnabled(false);
        this.lowFpsFrames = 0;
        this.hud.setScreenInfo({ muted: synth.muted, postFx: false });
      }
    } else if (this.fpsSmooth > 52) {
      this.lowFpsFrames = 0;
    }
    void dt;
  }

  private rotateTheme(): void {
    const i = (THEME_NAMES.indexOf(this.theme) + 1) % THEME_NAMES.length;
    this.theme = THEME_NAMES[i];
    this.backdrop.setTheme(this.theme);
    this.postfx.setTheme(this.theme);
    this.field.setTheme(this.theme);
    this.accent.setRGB(...accentRgb(this.theme));
    const bg = getTheme(this.theme).bg;
    this.particles.setFog(
      new THREE.Color(bg[0] / 255, bg[1] / 255, bg[2] / 255),
      40,
      120,
    );
  }

  // -------------------------------------------------------------------------
  // Best score
  // -------------------------------------------------------------------------

  private loadBest(): number {
    try {
      return Number(localStorage.getItem('vh3d.bestScore') ?? '0') || 0;
    } catch {
      return 0;
    }
  }

  private saveBest(v: number): void {
    try {
      localStorage.setItem('vh3d.bestScore', String(v));
    } catch {
      /* storage unavailable — best score is session-only */
    }
  }

  /**
   * Apply a volume change coming from the pause screen, repaint the HUD and
   * persist the new mix.
   */
  private adjustVolume(which: 'music' | 'sfx' | 'master', dir: 1 | -1): void {
    const step = VOLUME_STEP * dir;
    if (which === 'music') synth.setMusicVolume(synth.musicVolume + step);
    else if (which === 'sfx') synth.setSfxVolume(synth.sfxVolume + step);
    else synth.setVolume(synth.masterVolume + step);
    this.hud.setVolumes({
      music: synth.musicVolume,
      sfx: synth.sfxVolume,
      master: synth.masterVolume,
    });
    this.saveVolumes();
  }

  /** Persist the three volume levels. */
  private saveVolumes(): void {
    try {
      localStorage.setItem(
        VOLUME_KEY,
        JSON.stringify({
          music: synth.musicVolume,
          sfx: synth.sfxVolume,
          master: synth.masterVolume,
        }),
      );
    } catch {
      /* storage unavailable — the levels are session-only */
    }
  }

  /**
   * Restore the volume levels. Called before the audio graph exists: the
   * `Synth` stores the values even with no context, and the graph is built
   * from them.
   */
  private loadVolumes(): void {
    let raw: string | null = null;
    try {
      raw = localStorage.getItem(VOLUME_KEY);
    } catch {
      return;
    }
    if (!raw) return;
    try {
      const parsed = JSON.parse(raw) as Partial<Record<'music' | 'sfx' | 'master', number>>;
      if (typeof parsed.music === 'number') synth.setMusicVolume(parsed.music);
      if (typeof parsed.sfx === 'number') synth.setSfxVolume(parsed.sfx);
      if (typeof parsed.master === 'number') synth.setVolume(parsed.master);
    } catch {
      /* corrupt payload — keep the defaults */
    }
  }

  // -------------------------------------------------------------------------
  // Teardown
  // -------------------------------------------------------------------------

  dispose(): void {
    this.running = false;
    // The cursor-hidden class lives on <body>, which outlives the game.
    document.body.classList.remove('vh-cursor-hidden');
    this.cursorHidden = false;
    for (const d of this.disposers) d();
    this.disposers.length = 0;
    this.input.dispose();
    this.hud.unbind();
    this.hud.destroy();
    this.particles.dispose();
    this.debris.dispose();
    this.shock.dispose();
    this.boom.dispose();
    this.trail.dispose();
    this.backdrop.dispose();
    this.postfx.dispose();
    this.renderer.dispose();
  }

  get debugInfo(): string {
    return `${this.fpsSmooth.toFixed(0)} fps · frame ${this.frame} · post ${this.postFxEnabled ? 'on' : 'off'}`;
  }

  /**
   * Test-only control surface, used by tools/playtest.mjs. Exposed on
   * `window.voidHunter`; it can only skip FORWARD, never fake a result.
   *
   * A getter rather than a field: a class-field initializer captures `this`
   * before the constructor body has run, so the world/phase machinery the
   * closures reference would not exist yet.
   */
  get debug() {
    return {
      /** Jump straight to a boss fight so the boss presentation is verifiable. */
      forceBoss: (index = 0): void => {
        this.world.skipToBoss(Math.max(0, Math.min(3, index)));
        this.setPhase('BOSS_FIGHT');
      },
      /**
       * Fire the real `explode` recipe at a point, at a chosen size. Goes
       * through the same path a kill does, so a capture proves the sprite pool
       * is wired into the recipe and not just that the pool can draw.
       *
       * `slow` divides the animation duration, which is how the capture harness
       * gets every atlas frame on screen long enough to photograph.
       */
      explodeAt: (
        x = 0, y = 0, scale = 1,
        tint?: [number, number, number],
        slow = 1,
      ): void => {
        explode(this.ctx, {
          x, y, scale,
          color: tint ? new THREE.Color(tint[0], tint[1], tint[2]) : undefined,
          durationScale: slow,
        });
      },
      /** Current simulation phase, for assertions. */
      phase: (): GamePhase => this.phase,
      /** Live counters, for assertions. */
      stats: () => ({ ...this.world.stats, phase: this.phase }),
      /** Number of live particles/debris — used to assert the FX actually ran. */
      fxCounts: () => ({
        particles: this.particles.additive.activeCount + this.particles.alpha.activeCount,
        debris: this.debris.aliveCount,
        explosions: this.boom.aliveCount,
      }),
      /**
       * Audio state. The recorded OST only becomes audible after the decode
       * lands, and the decode happens while the title screen is up — so
       * "track ready but not playing" means the mode never switched, while
       * "ready and playing" means the whole chain works: data URI -> decode ->
       * source -> bgmBus.
       */
      audio: () => ({
        ctx: synth.ready ? 'running' : 'none',
        // The real state of the context: `ctx` above only says "a context
        // exists", and a suspended one would report 'running' all the same.
        ctxState: synth.ctxState,
        mode: synth.bgmMode,
        track: synth.trackState,
        muted: synth.muted,
        musicVolume: synth.musicVolume,
        sfxVolume: synth.sfxVolume,
        masterVolume: synth.masterVolume,
        sfxBusGain: synth.sfxBusGain,
        bgmBusGain: synth.bgmBusGain,
        masterGain: synth.masterGain,
        laserGainScale: synth.laserGainScale,
        // The laser rides the sfx bus, so this is the number that actually
        // reaches the master: 0.85 * 0.7647 = 0.65.
        laserEffectiveGain: synth.sfxBusGain * synth.laserGainScale,
        bgmPlaying: synth.bgmPlaying,
      }),
      /**
       * Crosshair position in canvas-relative pixels, so the harness can
       * compare it against the mouse position it set.
       */
      crosshair: (): { x: number; y: number; visible: boolean; painted: number } => {
        const sp = this.field.crosshair.object;
        const v = this._v2.set(sp.position.x, sp.position.y, sp.position.z).project(this.rig.camera);
        const r = this.canvas.getBoundingClientRect();
        return {
          x: (v.x * 0.5 + 0.5) * r.width,
          y: (-v.y * 0.5 + 0.5) * r.height,
          visible: sp.visible,
          painted: this.field.crosshair.opaquePixels,
        };
      },
      /** Bullet-vs-enemy geometry, to diagnose "shots fired but nothing hit". */
      collision: () => this.world.collisionProbe(),      /**
       * Where the ship is actually pointing, in degrees, plus the camera
       * dolly. Assertable evidence for the two framing/aim behaviours that
       * screenshots alone cannot prove: 0 = nose straight up, +90 = right.
       */
      aim: () => {
        const p = this.world.player;
        const live = this.world.bullets.filter((b) => b.active && b.friendly);
        // The NEWEST shot, not the mean: old rounds are still in flight with
        // their old heading, and averaging them says nothing about where the
        // gun is pointing right now.
        let newest: (typeof live)[number] | null = null;
        for (const b of live) if (!newest || b.age < newest.age) newest = b;
        const shotDeg = newest ? (Math.atan2(newest.vy, newest.vx) * 180) / Math.PI : null;
        const shotAge = newest ? newest.age : null;
        const pw = this.input.pointer.active
          ? this.input.pointerToWorld(this.rig.camera, this._dbg)
          : null;
        return {
          x: p.x,
          y: p.y,
          vx: p.vx,
          vy: p.vy,
          speed: Math.hypot(p.vx, p.vy),
          maxSpeed: PLAYER_SPEED,
          hitstop: this.world.hitstop,
          slowmoFactor: this.world.slowmoFactor,
          aimDeg: p.aimDeg,
          aimX: p.aimX,
          aimY: p.aimY,
          bank: p.bank,
          shotDeg,
          shotAge,
          friendlyShots: live.length,
          pointer: pw ? { x: pw.x, y: pw.y } : null,
          camZ: this.rig.camera.position.z,
          fov: this.rig.camera.fov,
          // The beam is drawn along the aim — assert the two agree.
          laserDeg: this.field.laserRotationDeg,
          laserActive: p.laserActive,
          // Liveness: a dead player fires nothing and ignores the pointer, so
          // any aim assertion has to be able to tell "not aiming" from "aimed
          // wrong".
          phase: this.phase,
          worldPhase: this.world.phase,
          hp: p.hp,
          dead: p.dead,
          lives: p.lives,
          fireCd: p.fireCd,
          firing: this.input.firing,
          pointerDown: this.input.pointer.down,
          shotsFired: this.world.stats.shotsFired,
        };
      },
      /** Enemy facing, sampled the same way: mean nose Y of the live enemies. */
      enemies: () => {
        const live = this.world.enemies.filter((e) => e.active);
        if (live.length === 0) return { count: 0, meanNoseY: null, fracDown: 0, byKind: {} };
        // A nose-up hull rotated by θ points at (-sin θ, cos θ): cos θ < 0 is
        // "looking down the screen", which is what these ships must do.
        const byKind: Record<string, { n: number; down: number }> = {};
        let down = 0;
        for (const e of live) {
          const ny = Math.cos(e.rotation);
          if (ny < 0) down++;
          const k = (byKind[e.kind] ??= { n: 0, down: 0 });
          k.n++;
          if (ny < 0) k.down++;
        }
        const flat: Record<string, number> = {};
        for (const [k, v] of Object.entries(byKind)) flat[k] = +(v.down / v.n).toFixed(2);
        return {
          count: live.length,
          meanNoseY: live.reduce((a, e) => a + Math.cos(e.rotation), 0) / live.length,
          fracDown: down / live.length,
          byKind: flat,
        };
      },
      setChassis: (c: PlayerChassis): void => {
        this.chassis = c;
        this.field.setChassis(c);
      },
      /**
       * Player-hull detail relief, 0..~0.5. Exposed because it is a look
       * parameter you cannot judge from a still: relief that reads as sheet
       * metal at rest can read as noise the moment the ship moves. 0 gives the
       * exact pre-relief shading, which is what an A/B capture compares against.
       */
      setBump: (v: number): void => {
        this.field.playerView.setBump(v);
      },
      /**
       * Player position projected to screen, normalised 0..1 over the canvas.
       * A capture harness needs this because the camera does NOT look at the
       * world origin — it follows the ship with a downward bias — so screen
       * position cannot be derived from world position without duplicating the
       * rig's math. `CameraRig.worldToScreen` already does it correctly.
       */
      shipScreen: (): { x: number; y: number } => {
        const p = this.world.player;
        const out = { x: 0, y: 0 };
        this.rig.worldToScreen(this._v.set(p.x, p.y, p.z), out);
        return out;
      },
    };
  }
}

const POWERUP_LABEL: Record<PowerupKind, string> = {
  weapon: 'WEAPON UP',
  hp: 'HULL REPAIR',
  bomb: 'BOMB +1',
  ring: 'GOLD RING',
  tech: 'TECH UPGRADE',
  points: 'BONUS POINTS',
  slowmo: 'TIME DILATION',
};

/** Theme accent as a 0..1 RGB triple for the procedural FX (not three.js). */
function accentRgb(theme: ThemeName): [number, number, number] {
  const a = getTheme(theme).accent;
  return [a[0] / 255, a[1] / 255, a[2] / 255];
}
