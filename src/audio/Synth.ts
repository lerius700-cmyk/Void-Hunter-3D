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

  /** The real state of the audio context, for the capture harness. */
  get ctxState(): AudioContextState | 'none' {
    return this.ctx?.state ?? 'none';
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

  /** The live music bus gain, for the capture harness. */
  get bgmBusGain(): number {
    return this.bgmBus?.gain.value ?? 0;
  }

  /** The live master gain, for the capture harness. */
  get masterGain(): number {
    return this.master?.gain.value ?? 0;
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
    if (!Number.isFinite(v)) return;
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
    if (!Number.isFinite(v)) return;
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
    // The decoded buffers are ~148 MB of float32 samples; dropping the
    // reference is what actually frees them.
    this.track.release();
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
