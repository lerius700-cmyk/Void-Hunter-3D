# Review package - Task 1 (los tres niveles de volumen en Synth)

No hay repo git: el paquete es el contenido actual de los archivos tocados.
Lo que el brief pedia esta en task-1-brief.md (compara contra ese archivo).

===== FILE: src/audio/Synth.ts =====
/**
 * VOID HUNTER 3D — procedural audio engine.
 *
 * Everything you hear is synthesized live with the Web Audio API: no audio
 * files, no fetch/decodeAudioData, no dependencies. This file owns the mixer,
 * the sustained laser voice and the looping BGM transport; the voice kit and
 * the one-shot recipes live in `./sfxRecipes`.
 *
 * Signal flow
 *   one-shots ─┐
 *   laser     ─┼─> sfxBus ────────────────────> master ─> limiter ─> destination
 *   BGM       ─┘   bgmBus ─> lowpass (pause) ─┘
 *
 * SFX deliberately bypass the lowpass: the pause effect should mute the music,
 * not the UI.
 *
 * Autoplay policy: nothing is created until {@link Synth.unlock} is called from
 * a user gesture. Every public method is a silent no-op before that, and also
 * after {@link Synth.dispose}, so the game loop never has to null-check.
 */

import {
  makeRng,
  noise,
  pulseWave,
  sfxRecipes,
  square,
  SFX_DURATION,
  type DutyCycle,
  type RecipeCtx,
  type SfxName,
} from './sfxRecipes';
import { TrackPlayer, type TrackSource } from './TrackPlayer';

// ---------------------------------------------------------------------------
// Tuning constants
// ---------------------------------------------------------------------------

/** Scheduler tick. Small enough to stay ahead of the horizon, cheap enough to ignore. */
const TICK_MS = 25;
/** How far ahead of the clock notes are committed. Standard Web Audio practice. */
const LOOKAHEAD_S = 0.12;
/** Notes are scheduled on a 16th-note grid. */
const STEPS_PER_BAR = 16;

/**
 * Default bus levels — the mix as designed. The pause screen's volume
 * controls start here, so opening the game changes nothing until the player
 * touches one.
 */
const DEFAULT_MUSIC_VOLUME = 0.9;
const DEFAULT_SFX_VOLUME = 0.85;
const DEFAULT_MASTER_VOLUME = 0.8;

/**
 * The laser voice gets an EXTRA attenuation on top of the bus reduction, so
 * its TOTAL gain lands exactly 35% below the original: `DEFAULT_SFX_VOLUME *
 * LASER_GAIN_SCALE` = 0.85 * 0.7647 = 0.65. The scale lives on the voice, not
 * on the bus, because the bus already applies its own reduction.
 *
 * It is frozen against the DEFAULT, never against the live effects level: if
 * it followed the slider, the laser would be attenuated twice (once by the
 * voice, once by the bus) and the player would hear the mix shift under them.
 */
const LASER_GAIN_SCALE = 0.65 / DEFAULT_SFX_VOLUME;

/** Pause lowpass: cutoff in Hz, resonance, and the pitch drop in semitones. */
const LOWPASS_HZ = 700;
const LOWPASS_OPEN_HZ = 18000;
const LOWPASS_Q = 0.8;
const LOWPASS_SEMITONES = -2;
/** Smooth ramp so engaging pause never clicks. */
const LOWPASS_RAMP_S = 0.12;

/** Lead chorus width, in cents. */
const CHORUS_CENTS = 7;

/** Per-name one-shot cap inside {@link ONESHOT_WINDOW_S} (anti rapid-fire mush). */
const ONESHOT_CAP = 4;
const ONESHOT_WINDOW_S = 0.05;
/** Global ceiling on overlapping one-shots, so a bomb chain cannot melt the mix. */
const MAX_ACTIVE_ONESHOTS = 24;

/** Sustained laser: fade-in, fade-out and the minimum gap between ticks. */
const LASER_FADE_IN_S = 0.04;
const LASER_FADE_OUT_S = 0.12;
/**
 * Minimum spacing between laser ticks. The sim ticks at 20 Hz (50 ms); 30 ms
 * keeps a stray faster caller from stacking zaps into a buzzsaw while still
 * letting every legitimate tick through.
 */
const LASER_TICK_MIN_INTERVAL_S = 0.03;

/** Set to true to hear the single guarded warning. */
const DEBUG = false;

function warn(message: string): void {
  if (DEBUG) console.warn(`[synth] ${message}`);
}

function clamp(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min;
  return Math.min(max, Math.max(min, v));
}

function clampHz(f: number): number {
  return clamp(f, 1, 18000);
}

/** Equal-tempered note lookup. 0 = A4 = 440 Hz. */
function noteHz(semitones: number): number {
  return 440 * Math.pow(2, semitones / 12);
}

type AudioContextCtor = new (options?: AudioContextOptions) => AudioContext;

/** `AudioContext` with the legacy webkit prefix, or null outside a browser. */
function resolveAudioContextCtor(): AudioContextCtor | null {
  const g = globalThis as typeof globalThis & { webkitAudioContext?: AudioContextCtor };
  if (typeof g.AudioContext === 'function') return g.AudioContext;
  if (typeof g.webkitAudioContext === 'function') return g.webkitAudioContext;
  return null;
}

/** Per-call tweaks for {@link Synth.play}. */
export interface SfxOpts {
  /** Frequency multiplier: 1 = untouched, 2 = one octave up. */
  pitch?: number;
  /** Amplitude multiplier: 1 = untouched. */
  gain?: number;
  /** Stereo position, -1 (left) .. 1 (right). */
  pan?: number;
}

/** BGM mood; each one is a full pattern over the same transport. */
export type BgmMode = 'title' | 'gameplay' | 'boss' | 'victory' | 'gameover';

// ---------------------------------------------------------------------------
// Music patterns
// ---------------------------------------------------------------------------

/** 0 none, 1 hat, 2 kick, 3 snare. */
type Drum = 0 | 1 | 2 | 3;

interface ModePattern {
  /** Base tempo before {@link Synth.setTempo}. */
  readonly bpm: number;
  /** Length of the loop in bars. */
  readonly bars: number;
  /** One chord root per bar, in semitones from A. */
  readonly chords: readonly number[];
  /** 16 steps of chord-tone index (into {@link CHORD_TONES}); null rests. */
  readonly arp: readonly (number | null)[];
  /** 16 steps of bass intervals, semitones from the current chord root. */
  readonly bass: readonly (number | null)[];
  /** `[step, semitone from A, length in steps]` — the written melody, not noodling. */
  readonly melody: readonly (readonly [number, number, number])[];
  /** 16 steps of drums. */
  readonly drums: readonly Drum[];
  /** If set, fall back to the title theme after this many bars. */
  readonly jingleBars?: number;
}

/** Triad + octave, as used by the arpeggio channel. */
const CHORD_TONES = [0, 3, 7, 12] as const;

/**
 * The score. Gameplay is Am–F–C–G at 150 BPM; the boss theme moves to 168 BPM in
 * A harmonic minor with a sixteenth-note hat and a raised leading tone.
 */
const PATTERNS: Record<BgmMode, ModePattern> = {
  title: {
    bpm: 96,
    bars: 4,
    chords: [0, -4, 3, -5], // Am – F – C – Em
    arp: [0, null, null, null, 1, null, null, null, 2, null, null, null, 1, null, null, null],
    bass: [-24, null, null, null, -24, null, null, null, -17, null, null, null, -24, null, null, null],
    melody: [
      [0, 12, 6],
      [8, 15, 4],
      [16, 19, 6],
      [32, 15, 8],
      [48, 7, 8],
    ],
    drums: [1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0],
  },

  gameplay: {
    bpm: 150,
    bars: 4,
    chords: [0, -4, 3, -2], // Am – F – C – G
    arp: [0, 2, 1, 3, 2, 1, 3, 2, 0, 2, 1, 3, 2, 3, 2, 1],
    bass: [-24, null, -24, null, -24, null, -17, null, -24, null, -24, null, -24, null, -12, null],
    melody: [
      [0, 12, 2], [2, 10, 2], [4, 7, 2], [6, 10, 2],
      [8, 12, 2], [10, 10, 2], [12, 8, 3],
      [16, 9, 2], [18, 7, 2], [20, 10, 2], [22, 12, 2],
      [24, 15, 2], [26, 14, 2], [28, 12, 2],
      [32, 10, 2], [34, 7, 2], [36, 9, 4],
      [40, 0, 3], [44, 3, 3],
      [48, 12, 2], [50, 10, 2], [52, 7, 2], [54, 10, 4],
    ],
    drums: [2, 0, 1, 0, 3, 0, 1, 0, 2, 0, 1, 0, 3, 0, 1, 1],
  },

  boss: {
    bpm: 168,
    bars: 4,
    chords: [0, -4, 5, -2], // Am – F – Dm – G
    arp: [0, 0, 2, 0, 3, 2, 0, 2, 0, 0, 2, 0, 3, 3, 2, 1],
    bass: [-24, -24, null, -24, -24, null, -17, null, -24, -24, null, -24, -17, -24, null, -12],
    melody: [
      [0, 12, 2], [2, 11, 2], [4, 12, 2], [6, 15, 2],
      [8, 12, 2], [10, 11, 2], [12, 8, 2], [14, 11, 2],
      [16, 12, 2], [18, 19, 2], [20, 17, 2], [22, 15, 2],
      [24, 20, 2], [26, 19, 2], [28, 17, 2], [30, 15, 2],
      [32, 12, 2], [34, 11, 2], [36, 7, 4],
      [40, 12, 2], [42, 19, 2], [44, 15, 2], [46, 12, 2],
      [48, 19, 2], [50, 17, 2], [52, 15, 2], [54, 11, 4],
    ],
    drums: [2, 1, 3, 1, 2, 1, 3, 1, 2, 1, 3, 1, 3, 1, 3, 1],
  },

  victory: {
    bpm: 140,
    bars: 2,
    chords: [0, 3], // Am – C
    arp: [0, null, 1, null, 2, null, 1, null, 0, null, 1, null, 2, null, 1, null],
    bass: [-24, null, null, null, -24, null, null, null, -24, null, -17, null, -24, null, null, null],
    melody: [
      [0, 12, 2], [2, 15, 2], [4, 19, 2], [6, 24, 4],
      [8, 22, 2], [10, 19, 2], [12, 15, 4],
      [16, 24, 2], [18, 19, 2], [20, 15, 2], [22, 12, 6],
    ],
    drums: [2, 0, 0, 0, 2, 0, 0, 0, 2, 0, 0, 0, 2, 0, 1, 1],
    jingleBars: 2,
  },

  gameover: {
    bpm: 76,
    bars: 2,
    chords: [0, -2], // Am – G
    arp: [0, null, null, null, null, null, null, null, 0, null, null, null, null, null, null, null],
    bass: [-24, null, null, null, -24, null, null, null, -17, null, null, null, -19, null, null, null],
    melody: [
      [0, 12, 4],
      [4, 8, 4],
      [8, 3, 4],
      [12, 5, 4],
      [16, 3, 4],
      [20, 0, 10],
    ],
    drums: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    jingleBars: 2,
  },
};

// ---------------------------------------------------------------------------
// Synth
// ---------------------------------------------------------------------------

/** Nodes held by the one sustained laser voice. */
interface LaserVoice {
  readonly osc: OscillatorNode;
  readonly sub: OscillatorNode;
  readonly lfo: OscillatorNode;
  readonly lfoGain: GainNode;
  readonly gain: GainNode;
}

interface ActiveVoice {
  readonly name: SfxName;
  readonly at: number;
  readonly until: number;
}

/**
 * The whole audio layer of VOID HUNTER 3D.
 *
 * Usage is: construct (or import the {@link synth} singleton), call
 * {@link Synth.unlock} from the first user gesture, then fire
 * {@link Synth.play} / {@link Synth.startBgm} freely. Every method is safe to
 * call at any time — before unlock, while suspended, or after dispose.
 */
export class Synth {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private limiter: DynamicsCompressorNode | null = null;
  private sfxBus: GainNode | null = null;
  private bgmBus: GainNode | null = null;
  private bgmFilter: BiquadFilterNode | null = null;

  /** The three user-facing levels. The master one is the `volume` field that
   *  already existed; the other two drive the buses. */
  private musicLevel = DEFAULT_MUSIC_VOLUME;
  private sfxLevel = DEFAULT_SFX_VOLUME;
  private volume = DEFAULT_MASTER_VOLUME;
  private mutedFlag = false;
  private disposed = false;

  private schedulerHandle: ReturnType<typeof setInterval> | null = null;
  private running = false;
  private mode: BgmMode = 'title';
  private tempoMult = 1;
  private step = 0;
  private nextStepTime = 0;
  private jingleBar = 0;

  private bgmDetuneCents = 0;
  /** Live BGM oscillators -> their base chorus detune, so pause can slide them. */
  private readonly bgmVoices = new Map<OscillatorNode, number>();

  /**
   * The recorded in-game track. It plays instead of the synthesised patterns
   * everywhere: the menus use its first 24 seconds as a loop, and `gameplay`
   * / `boss` use the full 6:02 recording.
   *
   * If the track cannot be decoded — a browser without Opus support, say —
   * the synth patterns take over so the game never goes silent.
   */
  private readonly track = new TrackPlayer(
    () => this.onTrackFailed(),
    () => this.onTrackStarted(),
  );
  /** Which recording the track should play: 'full' for the action, 'loop' for
   *  the menus. */
  private trackSource: TrackSource = 'full';
  /** True while the recorded track is the BGM source. */
  private trackActive = false;
  /** True while the BGM bus is up. `stopBgm()` fades it out; the recorded
   *  track keeps running underneath so an unpause resumes where it left off
   *  instead of rewinding. */
  private bgmAudible = false;

  private laser: LaserVoice | null = null;
  private lastLaserTick = -1;

  private readonly activeVoices: ActiveVoice[] = [];
  private playCounter = 0;

  // -- Lifecycle ------------------------------------------------------------

  /**
   * Create (or resume) the AudioContext.
   *
   * Browsers only allow this from a user gesture, so call it from the first
   * click/keypress — the title screen is the natural place. Safe to call more
   * than once and safe to call when `AudioContext` does not exist: it resolves
   * either way and every other method degrades to a no-op.
   */
  async unlock(): Promise<void> {
    if (this.disposed) return;
    if (this.ctx) {
      await this.resume();
      return;
    }
    const Ctor = resolveAudioContextCtor();
    if (!Ctor) {
      warn('no AudioContext available; running silent');
      return;
    }
    try {
      const ctx = new Ctor({ latencyHint: 'interactive' });
      this.ctx = ctx;
      this.buildGraph(ctx);
      // Start decoding the OST now, while the title screen is up. The decode
      // expands 6 minutes of Opus into a ~139 MB float32 buffer, which takes a
      // few hundred milliseconds; doing it here means gameplay starts with the
      // track ready instead of stalling on it.
      this.track.prepare(ctx);
      await this.resume();
    } catch {
      warn('AudioContext creation failed; running silent');
      this.ctx = null;
      this.master = null;
      this.limiter = null;
      this.sfxBus = null;
      this.bgmBus = null;
      this.bgmFilter = null;
    }
  }

  /** True once a live AudioContext and its mixer exist. */
  get ready(): boolean {
    return !this.disposed && this.ctx !== null && this.sfxBus !== null;
  }

  /** Build the mixer once, right after the context exists. */
  private buildGraph(ctx: AudioContext): void {
    // Gentle limiter: stacked explosions must not clip the output.
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.setValueAtTime(-12, ctx.currentTime);
    limiter.knee.setValueAtTime(10, ctx.currentTime);
    limiter.ratio.setValueAtTime(8, ctx.currentTime);
    limiter.attack.setValueAtTime(0.003, ctx.currentTime);
    limiter.release.setValueAtTime(0.15, ctx.currentTime);
    limiter.connect(ctx.destination);

    const master = ctx.createGain();
    master.gain.value = this.mutedFlag ? 0 : this.volume;
    master.connect(limiter);

    const sfxBus = ctx.createGain();
    sfxBus.gain.value = this.sfxLevel;
    sfxBus.connect(master);

    const bgmFilter = ctx.createBiquadFilter();
    bgmFilter.type = 'lowpass';
    bgmFilter.frequency.value = LOWPASS_OPEN_HZ;
    bgmFilter.Q.value = LOWPASS_Q;
    bgmFilter.connect(master);

    const bgmBus = ctx.createGain();
    bgmBus.gain.value = 0; // faded up by startBgm()
    bgmBus.connect(bgmFilter);

    this.limiter = limiter;
    this.master = master;
    this.sfxBus = sfxBus;
    this.bgmFilter = bgmFilter;
    this.bgmBus = bgmBus;
  }

  /** Resume a context the browser suspended (tab hidden, autoplay policy). */
  private async resume(): Promise<void> {
    const ctx = this.ctx;
    if (!ctx) return;
    try {
      if (ctx.state === 'suspended') await ctx.resume();
    } catch {
      warn('resume() rejected; staying silent until the next gesture');
    }
  }

  /** True while the BGM transport is running AND audible. The recorded track
   *  keeps its source alive through a pause (the bus is what gets muted), so
   *  the bus state is what decides whether the BGM is "playing". */
  get bgmPlaying(): boolean {
    if (this.disposed) return false;
    if (!this.bgmAudible) return false;
    return this.trackActive ? this.track.playing : this.running;
  }

  /** The BGM pattern currently selected. */
  get bgmMode(): BgmMode {
    return this.mode;
  }

  /** The live SFX bus gain, for the capture harness. */
  get sfxBusGain(): number {
    return this.sfxBus?.gain.value ?? this.sfxLevel;
  }

  /** The laser-only extra attenuation, for the capture harness. */
  get laserGainScale(): number {
    return LASER_GAIN_SCALE;
  }

  /** The master volume, 0..1. */
  get masterVolume(): number {
    return this.volume;
  }

  /** The music bus level, 0..1. */
  get musicVolume(): number {
    return this.musicLevel;
  }

  /** The effects bus level, 0..1. */
  get sfxVolume(): number {
    return this.sfxLevel;
  }

  /**
   * Set the music level. The bus is left alone while the music is not audible
   * (paused, or still decoding): the next fade picks the new value up, so
   * there is never a click and never a fade to an audible bus mid-pause.
   */
  setMusicVolume(v: number): void {
    this.musicLevel = clamp(v, 0, 1);
    const ctx = this.ctx;
    const bus = this.bgmBus;
    if (!ctx || !bus || !this.bgmAudible) return;
    const now = ctx.currentTime;
    bus.gain.cancelScheduledValues(now);
    bus.gain.setValueAtTime(bus.gain.value, now);
    bus.gain.linearRampToValueAtTime(this.musicLevel, now + 0.05);
  }

  /** Set the effects level. The bus ramps so the change does not click. */
  setSfxVolume(v: number): void {
    this.sfxLevel = clamp(v, 0, 1);
    const ctx = this.ctx;
    const bus = this.sfxBus;
    if (!ctx || !bus) return;
    const now = ctx.currentTime;
    bus.gain.cancelScheduledValues(now);
    bus.gain.setValueAtTime(bus.gain.value, now);
    bus.gain.linearRampToValueAtTime(this.sfxLevel, now + 0.05);
  }

  /**
   * Release every node and close the context. Idempotent; afterwards the
   * instance stays safe to call but produces no sound.
   */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.running = false;
    this.bgmAudible = false;
    this.haltScheduler();
    this.stopLaser();
    this.track.stop();
    this.bgmVoices.clear();
    this.activeVoices.length = 0;

    const nodes = [this.sfxBus, this.bgmBus, this.bgmFilter, this.master, this.limiter];
    for (const node of nodes) {
      if (!node) continue;
      try {
        node.disconnect();
      } catch {
        /* already detached */
      }
    }
    this.sfxBus = null;
    this.bgmBus = null;
    this.bgmFilter = null;
    this.master = null;
    this.limiter = null;

    const ctx = this.ctx;
    this.ctx = null;
    if (ctx) {
      try {
        void ctx.close().catch(() => {
          /* context already closed */
        });
      } catch {
        /* closing a dead context is not an error worth surfacing */
      }
    }
  }

  // -- Mixing ---------------------------------------------------------------

  /** True while the master output is muted. */
  get muted(): boolean {
    return this.mutedFlag;
  }

  /** Flip mute and report the new state. */
  toggleMute(): boolean {
    this.mutedFlag = !this.mutedFlag;
    this.applyMasterGain();
    return this.mutedFlag;
  }

  /**
   * Set the master volume, 0..1. Values outside the range are clamped.
   * Does nothing audible while muted.
   */
  setVolume(v: number): void {
    this.volume = clamp(v, 0, 1);
    this.applyMasterGain();
  }

  /** Push the current volume/mute state onto the master gain with a short ramp. */
  private applyMasterGain(): void {
    const ctx = this.ctx;
    const master = this.master;
    if (!ctx || !master) return;
    const now = ctx.currentTime;
    const target = this.mutedFlag ? 0 : this.volume;
    master.gain.cancelScheduledValues(now);
    master.gain.setValueAtTime(master.gain.value, now);
    master.gain.linearRampToValueAtTime(target, now + 0.03);
  }

  // -- One-shots ------------------------------------------------------------

  /**
   * Fire a sound effect.
   *
   * `pitch`/`gain` scale the recipe, `pan` places it in the stereo field.
   * The sustained laser names are intercepted and routed to their own voice.
   * Requests beyond the per-name or global voice budget are dropped, so rapid
   * fire degrades into fewer sounds rather than mush.
   */
  play(name: SfxName, opts: SfxOpts = {}): void {
    if (this.disposed) return;
    const ctx = this.ctx;
    if (!ctx || ctx.state === 'closed') return;

    const pitch = clamp(opts.pitch ?? 1, 0.25, 4);
    const gain = clamp(opts.gain ?? 1, 0, 4);

    if (name === 'laser_start') {
      this.startLaser(pitch, gain);
      return;
    }
    if (name === 'laser_loop_stop') {
      this.stopLaser();
      return;
    }
    if (name === 'laser_tick') {
      this.laserTick(pitch, gain);
      return;
    }

    const bus = this.sfxBus;
    const recipe = sfxRecipes[name];
    if (!bus || !recipe) return;

    const now = ctx.currentTime;
    if (!this.takeVoiceSlot(name, now)) return;

    const pan = clamp(opts.pan ?? 0, -1, 1);
    let dest: GainNode = bus;
    if (pan !== 0) {
      // One throwaway chain per panned shot: gain -> panner -> SFX bus. The
      // timer only tears the chain down, it never schedules sound.
      const panner = ctx.createStereoPanner();
      panner.pan.value = pan;
      dest = ctx.createGain();
      dest.connect(panner);
      panner.connect(bus);
      setTimeout(() => {
        try {
          dest.disconnect();
          panner.disconnect();
        } catch {
          /* already detached */
        }
      }, (SFX_DURATION[name] + 0.25) * 1000);
    }

    const rc: RecipeCtx = {
      ctx,
      dest,
      time: now + 0.001,
      rng: makeRng(name, this.playCounter++),
      pitch,
      gain,
    };
    try {
      recipe(rc);
    } catch {
      warn(`recipe "${name}" threw; skipping`);
    }
  }

  /**
   * Reserve a voice slot: at most {@link ONESHOT_CAP} of the same sound per
   * {@link ONESHOT_WINDOW_S}, and never more than {@link MAX_ACTIVE_ONESHOTS} at
   * once. Returns false when the caller should be dropped.
   */
  private takeVoiceSlot(name: SfxName, now: number): boolean {
    for (let i = this.activeVoices.length - 1; i >= 0; i--) {
      if (this.activeVoices[i].until <= now) this.activeVoices.splice(i, 1);
    }
    if (this.activeVoices.length >= MAX_ACTIVE_ONESHOTS) return false;

    let sameName = 0;
    const cutoff = now - ONESHOT_WINDOW_S;
    for (const v of this.activeVoices) {
      if (v.name === name && v.at > cutoff) sameName++;
    }
    if (sameName >= ONESHOT_CAP) return false;

    this.activeVoices.push({ name, at: now, until: now + SFX_DURATION[name] });
    return true;
  }

  // -- Sustained laser ------------------------------------------------------

  /**
   * Allocate the one persistent laser voice and fade it in. A second call
   * while the voice is alive is ignored, so a naive caller cannot stack beams.
   */
  private startLaser(pitch: number, gain: number): void {
    const ctx = this.ctx;
    const bus = this.sfxBus;
    if (!ctx || !bus || this.disposed) return;
    if (this.laser) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.setPeriodicWave(pulseWave(ctx, 0.5));
    osc.frequency.value = clampHz(190 * pitch);
    osc.detune.value = 0;

    // A fifth above adds the bite; the wobble keeps it from sounding static.
    const sub = ctx.createOscillator();
    sub.setPeriodicWave(pulseWave(ctx, 0.25));
    sub.frequency.value = clampHz(285 * pitch);
    sub.detune.value = 4;

    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.value = 7.5;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 11;
    lfo.connect(lfoGain);
    lfoGain.connect(osc.detune);

    const vgain = ctx.createGain();
    vgain.gain.setValueAtTime(0.0001, now);
    vgain.gain.linearRampToValueAtTime(
      0.22 * gain * LASER_GAIN_SCALE,
      now + LASER_FADE_IN_S,
    );

    osc.connect(vgain);
    sub.connect(vgain);
    vgain.connect(bus);

    osc.start(now);
    sub.start(now);
    lfo.start(now);

    this.laser = { osc, sub, lfo, lfoGain, gain: vgain };
  }

  /** Ramp the laser voice down and release its nodes. No-op if not running. */
  private stopLaser(): void {
    const ctx = this.ctx;
    const voice = this.laser;
    if (!ctx || !voice) {
      this.laser = null;
      return;
    }
    this.laser = null;

    const now = ctx.currentTime;
    const stopAt = now + LASER_FADE_OUT_S + 0.02;
    voice.gain.gain.cancelScheduledValues(now);
    voice.gain.gain.setValueAtTime(voice.gain.gain.value, now);
    voice.gain.gain.linearRampToValueAtTime(0.0001, now + LASER_FADE_OUT_S);
    for (const node of [voice.osc, voice.sub, voice.lfo]) {
      try {
        node.stop(stopAt);
      } catch {
        /* already stopped */
      }
    }
  }

  /** Short per-tick zap, rate-limited so fast callers cannot buzzsaw. */
  private laserTick(pitch: number, gain: number): void {
    const ctx = this.ctx;
    const bus = this.sfxBus;
    if (!ctx || !bus || this.disposed) return;
    const now = ctx.currentTime;
    if (now - this.lastLaserTick < LASER_TICK_MIN_INTERVAL_S) return;
    this.lastLaserTick = now;

    const rc: RecipeCtx = {
      ctx,
      dest: bus,
      time: now + 0.001,
      rng: makeRng('laser_tick', this.playCounter++),
      pitch,
      gain,
    };
    try {
      square(
        rc,
        1400 * clamp(pitch, 0.25, 4),
        0.028,
        0.1 * clamp(gain, 0, 4) * LASER_GAIN_SCALE,
        {
          duty: 0.12,
          slideTo: 700,
          attack: 0.0008,
        },
      );
    } catch {
      warn('laser tick threw; skipping');
    }
  }

  // -- BGM transport --------------------------------------------------------

  /** Start (or resume) the looping BGM. Repeated calls do not stack transport. */
  startBgm(): void {
    const ctx = this.ctx;
    const bus = this.bgmBus;
    if (!ctx || !bus || this.disposed) return;
    this.bgmAudible = true;

    // The recorded track is the BGM whenever it decoded: the menus play the
    // 24 s loop, the action plays the full recording. The synth patterns are
    // only the fallback for a browser that cannot decode the track.
    if (!this.track.broken) {
      if (!this.trackActive) this.switchBgmSource(true);
      // Idempotent for the SAME source: an unpause must not rewind the music.
      this.track.play(ctx, bus, this.trackSource);
      // The track may still be decoding: keep the synth patterns going as an
      // underlay until it takes over.
      if (!this.track.playing) this.startSynthUnderlay();
      const now = ctx.currentTime;
      bus.gain.cancelScheduledValues(now);
      bus.gain.setValueAtTime(bus.gain.value, now);
      bus.gain.linearRampToValueAtTime(this.musicLevel, now + 0.15);
      return;
    }

    if (!this.running) {
      this.running = true;
      this.step = 0;
      this.jingleBar = 0;
      this.nextStepTime = ctx.currentTime + 0.08;
      const now = ctx.currentTime;
      bus.gain.cancelScheduledValues(now);
      bus.gain.setValueAtTime(bus.gain.value, now);
      bus.gain.linearRampToValueAtTime(this.musicLevel, now + 0.15);
    }
    this.startScheduler();
  }

  /** Stop the BGM, fading the bus out so the loop does not click. */
  stopBgm(): void {
    this.running = false;
    this.haltScheduler();
    this.bgmAudible = false;
    const ctx = this.ctx;
    const bus = this.bgmBus;
    if (!ctx || !bus) return;
    const now = ctx.currentTime;
    bus.gain.cancelScheduledValues(now);
    bus.gain.setValueAtTime(bus.gain.value, now);
    bus.gain.linearRampToValueAtTime(0, now + 0.12);
  }

  /**
   * Swap the BGM pattern (e.g. `gameplay` -> `boss` when GOLIATH arrives).
   * The scheduler keeps running: only the pattern and its playhead change.
   */
  setBgmMode(mode: BgmMode): void {
    this.mode = mode;
    this.jingleBar = 0;
    this.step = 0;
    // The source is chosen BEFORE the context guard: `Game` calls
    // setBgmMode('title') from its constructor, before the AudioContext exists,
    // and that first call is the one that decides what the menus play.
    this.trackSource = mode === 'gameplay' || mode === 'boss' ? 'full' : 'loop';
    const ctx = this.ctx;
    const bus = this.bgmBus;
    if (!ctx || !bus || this.disposed) return;

    // 'full' is the six-minute recording for the action; 'loop' is the first
    // 24 seconds for the menus. A track that failed to decode never gets
    // another chance — the synth patterns cover for it instead.
    const wantTrack = !this.track.broken;
    if (wantTrack !== this.trackActive) {
      this.switchBgmSource(wantTrack);
    } else if (wantTrack) {
      this.track.play(ctx, bus, this.trackSource);
    }
    if (!wantTrack && this.running) {
      this.nextStepTime = Math.max(this.nextStepTime, ctx.currentTime + 0.05);
    }
  }

  /**
   * Swap between the synthesised patterns and the recorded OST.
   *
   * Both sources feed the same `bgmBus`, so the pause lowpass, the master
   * volume and the mute apply to whichever is playing. Only one is alive at a
   * time — the synth scheduler is halted while the track runs, and the track's
   * source is stopped when the synth takes over.
   */
  private switchBgmSource(useTrack: boolean): void {
    const ctx = this.ctx;
    const bus = this.bgmBus;
    if (!ctx || !bus) return;
    this.trackActive = useTrack;
    if (useTrack) {
      this.track.play(ctx, bus, this.trackSource);
      // The track may still be decoding. Keep the synth patterns running
      // underneath so the menu is never silent; `onTrackStarted` hands the BGM
      // over when the track actually starts.
      if (this.track.playing) {
        this.running = false;
        this.haltScheduler();
      } else {
        this.startSynthUnderlay();
      }
      const now = ctx.currentTime;
      bus.gain.cancelScheduledValues(now);
      bus.gain.setValueAtTime(bus.gain.value, now);
      bus.gain.linearRampToValueAtTime(this.musicLevel, now + 0.15);
    } else {
      this.track.stop();
      this.running = true;
      this.step = 0;
      this.jingleBar = 0;
      this.nextStepTime = ctx.currentTime + 0.05;
      this.startScheduler();
    }
    // Both branches re-assert the bus level: the bus may have been faded to
    // zero by a pause, and the incoming source would otherwise start muted.
    const now = ctx.currentTime;
    bus.gain.cancelScheduledValues(now);
    bus.gain.setValueAtTime(bus.gain.value, now);
    bus.gain.linearRampToValueAtTime(this.musicLevel, now + 0.15);
    this.bgmAudible = true;
  }

  /**
   * The recorded track could not be decoded — a browser without Opus support,
   * or a corrupt payload. Hand the BGM back to the synth patterns so gameplay
   * is never silent, and stop trying the track for the rest of the session.
   */
  private onTrackFailed(): void {
    if (!this.trackActive) return;
    this.switchBgmSource(false);
  }

  /**
   * The recorded track just started playing: hand the BGM over from the synth
   * patterns that were covering for the decode.
   */
  private onTrackStarted(): void {
    if (!this.running) return;
    this.running = false;
    this.haltScheduler();
  }

  /**
   * Start the synth patterns as an underlay for a track that is still
   * decoding. Six minutes of Opus takes a few hundred milliseconds to decode,
   * and a silent menu is worse than a synthesized pattern for that long.
   * `onTrackStarted` halts them when the track takes over.
   */
  private startSynthUnderlay(): void {
    const ctx = this.ctx;
    if (!ctx || this.running) return;
    this.running = true;
    this.step = 0;
    this.jingleBar = 0;
    this.nextStepTime = ctx.currentTime + 0.05;
    this.startScheduler();
  }

  /** Read-only view of the recorded track, for the debug probe. */
  get trackState(): {
    ready: boolean;
    playing: boolean;
    decoding: boolean;
    broken: boolean;
    active: boolean;
    source: TrackSource | null;
  } {
    return {
      ready: this.track.ready,
      playing: this.track.playing,
      decoding: this.track.decoding,
      broken: this.track.broken,
      active: this.trackActive,
      source: this.track.currentSource,
    };
  }

  /** Multiply the BGM tempo; 1 is normal, 1.25 speeds a boss phase up. */
  setTempo(mult: number): void {
    this.tempoMult = clamp(mult, 0.25, 4);
  }

  /**
   * Pause effect: slam the music bus through a lowpass and drop the whole
   * arrangement ~2 semitones, mimicking the original pause lowpass. Ramps over
   * {@link LOWPASS_RAMP_S} so nothing clicks. SFX bypass this filter.
   */
  setLowpass(enabled: boolean): void {
    const ctx = this.ctx;
    const filter = this.bgmFilter;
    if (!ctx || !filter) return;

    const now = ctx.currentTime;
    filter.frequency.cancelScheduledValues(now);
    filter.frequency.setValueAtTime(filter.frequency.value, now);
    filter.frequency.linearRampToValueAtTime(enabled ? LOWPASS_HZ : LOWPASS_OPEN_HZ, now + LOWPASS_RAMP_S);

    this.bgmDetuneCents = enabled ? LOWPASS_SEMITONES * 100 : 0;
    for (const [osc, base] of this.bgmVoices) {
      osc.detune.cancelScheduledValues(now);
      osc.detune.setValueAtTime(osc.detune.value, now);
      osc.detune.linearRampToValueAtTime(base + this.bgmDetuneCents, now + LOWPASS_RAMP_S);
    }
  }

  private startScheduler(): void {
    if (this.schedulerHandle !== null) return;
    this.schedulerHandle = setInterval(() => this.pump(), TICK_MS);
  }

  private haltScheduler(): void {
    if (this.schedulerHandle === null) return;
    clearInterval(this.schedulerHandle);
    this.schedulerHandle = null;
  }

  /** Length of one 16th-note step at the current mode and tempo. */
  private stepDuration(): number {
    const bpm = clamp(PATTERNS[this.mode].bpm * this.tempoMult, 30, 400);
    return 60 / bpm / 4;
  }

  /**
   * Lookahead pump: commit every step that falls inside the next
   * {@link LOOKAHEAD_S} to the audio clock. Notes are scheduled ahead of time so
   * they land sample-accurately regardless of the render loop or a busy main
   * thread — no setTimeout is ever used to place a note.
   */
  private pump(): void {
    const ctx = this.ctx;
    if (!ctx || this.disposed || !this.running) return;

    // A backgrounded tab can starve the interval; resync instead of bursting.
    if (this.nextStepTime < ctx.currentTime - 0.5) {
      this.nextStepTime = ctx.currentTime + 0.05;
      this.step = 0;
    }

    const horizon = ctx.currentTime + LOOKAHEAD_S;
    const steps = PATTERNS[this.mode].bars * STEPS_PER_BAR;
    let guard = 0;
    while (this.nextStepTime < horizon && guard++ < 64) {
      this.scheduleStep(this.step, this.nextStepTime);
      this.nextStepTime += this.stepDuration();
      this.step++;
      if (this.step >= steps) {
        this.step = 0;
        this.onBarComplete();
      }
    }
  }

  /** Jingles are one-shot: after their bars, fall back to the title theme. */
  private onBarComplete(): void {
    const pattern = PATTERNS[this.mode];
    if (!pattern.jingleBars) return;
    this.jingleBar++;
    if (this.jingleBar >= pattern.jingleBars) {
      this.mode = 'title';
      this.jingleBar = 0;
    }
  }

  /** Schedule every voice that fires on one 16th-note step. */
  private scheduleStep(step: number, time: number): void {
    const ctx = this.ctx;
    const bus = this.bgmBus;
    if (!ctx || !bus || this.disposed) return;

    const pattern = PATTERNS[this.mode];
    const inBar = step % STEPS_PER_BAR;
    const bar = Math.floor(step / STEPS_PER_BAR);
    const chordRoot = pattern.chords[bar % pattern.chords.length];
    const stepDur = this.stepDuration();

    // Triangle bass.
    const bassNote = pattern.bass[inBar];
    if (bassNote !== null && bassNote !== undefined) {
      this.bgmVoice({
        freq: noteHz(chordRoot + bassNote),
        time,
        dur: stepDur * 0.9,
        gain: 0.22,
        type: 'triangle',
        dest: bus,
      });
    }

    // Pulse arpeggio.
    const arpNote = pattern.arp[inBar];
    if (arpNote !== null && arpNote !== undefined) {
      this.bgmVoice({
        freq: noteHz(chordRoot + CHORD_TONES[arpNote] + 12),
        time,
        dur: stepDur * 0.75,
        gain: 0.075,
        duty: 0.25,
        dest: bus,
      });
    }

    // Lead melody, doubled by ±7 cents for width.
    for (const [evStep, semitone, durSteps] of pattern.melody) {
      if (evStep !== step) continue;
      this.bgmVoice({
        freq: noteHz(semitone),
        time,
        dur: durSteps * stepDur * 0.92,
        gain: 0.2,
        duty: 0.5,
        chorus: true,
        dest: bus,
      });
    }

    // Noise channel: kick is a triangle drop, hat and snare are filtered noise.
    const drum = pattern.drums[inBar];
    if (drum === 2) {
      this.bgmVoice({ freq: 130, slideTo: 46, time, dur: 0.1, gain: 0.3, type: 'triangle', dest: bus });
    }
    if (drum === 1 || drum === 3) {
      noise(this.bgmRc(ctx, time, bus), drum === 3 ? 0.11 : 0.03, drum === 3 ? 0.16 : 0.07, {
        filterType: drum === 3 ? 'bandpass' : 'highpass',
        freqFrom: drum === 3 ? 2400 : 8000,
        freqTo: drum === 3 ? 1200 : 11000,
        Q: drum === 3 ? 1.1 : 0.7,
      });
    }
  }

  /** Short-lived recipe context used for the drum channel. */
  private bgmRc(ctx: AudioContext, time: number, dest: GainNode): RecipeCtx {
    return {
      ctx,
      dest,
      time,
      rng: makeRng('drum', Math.round(time * 1000)),
      pitch: 1,
      gain: 1,
    };
  }

  /**
   * One pitched BGM voice, tracked so the pause lowpass can slide its pitch.
   * Two oscillators are created when `chorus` is set; at most a handful are ever
   * alive at once, well under the CPU budget.
   */
  private bgmVoice(opts: {
    freq: number;
    time: number;
    dur: number;
    gain: number;
    dest: GainNode;
    type?: OscillatorType;
    duty?: DutyCycle;
    slideTo?: number;
    chorus?: boolean;
  }): void {
    const ctx = this.ctx;
    if (!ctx || this.disposed) return;

    const t0 = Math.max(opts.time, ctx.currentTime);
    const dur = Math.max(0.02, opts.dur);
    const attack = Math.min(0.005, dur * 0.2);
    const decay = Math.max(0.02, dur - attack);
    const offsets = opts.chorus ? [0, CHORUS_CENTS] : [0];

    for (const offset of offsets) {
      const osc = ctx.createOscillator();
      if (opts.duty !== undefined) osc.setPeriodicWave(pulseWave(ctx, opts.duty));
      else osc.type = opts.type ?? 'triangle';
      osc.frequency.setValueAtTime(clampHz(opts.freq), t0);
      if (opts.slideTo !== undefined) {
        osc.frequency.exponentialRampToValueAtTime(clampHz(opts.slideTo), t0 + dur);
      }
      osc.detune.setValueAtTime(offset + this.bgmDetuneCents, t0);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(Math.max(0.0002, opts.gain), t0 + attack);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + attack + decay);

      osc.connect(g);
      g.connect(opts.dest);

      this.bgmVoices.set(osc, offset);
      osc.onended = () => {
        this.bgmVoices.delete(osc);
      };
      osc.start(t0);
      osc.stop(t0 + attack + decay + 0.02);
    }
  }
}

/** Module-level singleton the game imports. */
export const synth = new Synth();


===== FILE: src/core/Game.ts =====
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
  /** True while the OS cursor is hidden and the spatial crosshair is shown. */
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
   * Hide the OS cursor while the pointer is inside the page and show the
   * spatial crosshair instead. The class is only touched on change — writing
   * `style.cursor` every frame is a DOM mutation per frame for nothing.
   */
  private syncCursorVisibility(): void {
    const want = this.input.pointer.active;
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
        mode: synth.bgmMode,
        track: synth.trackState,
        muted: synth.muted,
        volume: synth.masterVolume,
        musicVolume: synth.musicVolume,
        sfxVolume: synth.sfxVolume,
        masterVolume: synth.masterVolume,
        sfxBusGain: synth.sfxBusGain,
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
      crosshair: (): { x: number; y: number; visible: boolean } => {
        const sp = this.field.crosshair.object;
        const v = this._v2.set(sp.position.x, sp.position.y, sp.position.z).project(this.rig.camera);
        const r = this.canvas.getBoundingClientRect();
        return {
          x: (v.x * 0.5 + 0.5) * r.width,
          y: (-v.y * 0.5 + 0.5) * r.height,
          visible: sp.visible,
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
          slowmo: this.world.slowmoFactor,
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

