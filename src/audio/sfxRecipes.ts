/**
 * VOID HUNTER 3D — procedural 8-bit SFX: voice kit + recipes.
 *
 * Port of the pygame synth layer (`src/audio/` of the original game): every
 * sound is synthesized at call time from oscillators and a cached noise buffer.
 * There are no audio files, no decodeAudioData and no external dependencies.
 *
 * This module owns the *musical building blocks* (pulse waves, envelopes,
 * noise) and the 30+ one-shot recipes. `Synth.ts` owns the mixer, the
 * sustained laser voice and the BGM transport, and imports from here — the
 * dependency only ever points that way so the two files cannot form a cycle.
 *
 * DSP notes
 *   - Pulse waves use a cached `PeriodicWave` built from the Fourier series of
 *     a duty-cycle pulse (2/(n*pi) * sin(n*pi*duty)) instead of a WaveShaper:
 *     band-limited, one node fewer, and the duty is a compile-time-ish lookup.
 *   - Every envelope ends on 0.0001 rather than 0 because
 *     `exponentialRampToValueAtTime` throws on a zero target.
 *   - Noise is a single 2 s mono buffer per context, read from a random offset
 *     and looped, so one buffer serves every explosion and drum hit.
 */

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

/** Every sound the game loop can ask for. */
export type SfxName =
  | 'shoot_l1' | 'shoot_l2' | 'shoot_l3'
  | 'laser_start' | 'laser_loop_stop' | 'laser_tick'
  | 'hit' | 'hit_player' | 'explode_small' | 'explode_medium' | 'explode_large'
  | 'powerup' | 'heal' | 'gold_ring' | 'bomb' | 'missile_launch'
  | 'dash' | 'overheat' | 'charge_l2' | 'charge_l3' | 'multiplier_max'
  | 'wave_clear' | 'boss_warn' | 'boss_phase' | 'boss_death' | 'victory'
  | 'game_over' | 'ui_move' | 'ui_select' | 'ui_pause' | 'perfect';

/** Everything a recipe needs to build its voices. */
export interface RecipeCtx {
  /** Context to create nodes on. */
  ctx: BaseAudioContext;
  /** Where the recipe's output should land (an SFX bus or per-shot gain). */
  dest: GainNode;
  /** Absolute context time for the first event, in seconds. */
  time: number;
  /** Seeded RNG in [0, 1) — keeps per-play variation reproducible. */
  rng: () => number;
  /** Frequency multiplier applied by the caller (1 = untouched, 2 = octave up). */
  pitch: number;
  /** Amplitude multiplier applied by the caller (1 = untouched). */
  gain: number;
}

/** A one-shot sound definition. Must never throw; must schedule nothing in the future. */
export type SfxRecipe = (rc: RecipeCtx) => void;

/** Pulse duty cycles that map to the NES/GB-style sounds we want. */
export type DutyCycle = 0.12 | 0.25 | 0.5 | 0.75;

// ---------------------------------------------------------------------------
// Small numeric helpers
// ---------------------------------------------------------------------------

const MIN_HZ = 1;
const MAX_HZ = 18000;
const SILENT = 0.0001;

/** Keep oscillator frequencies inside the range Web Audio accepts. */
function clampHz(f: number): number {
  if (!Number.isFinite(f)) return MIN_HZ;
  return Math.min(MAX_HZ, Math.max(MIN_HZ, f));
}

/** Clamp any value into [min, max], tolerating NaN. */
function clamp(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min;
  return Math.min(max, Math.max(min, v));
}

/** mulberry32 — tiny deterministic PRNG, used for jitter and noise content. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return function next(): number {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Build a seeded RNG for a given string + salt.
 * Exported so `Synth.ts` can give every `play()` call a reproducible seed.
 */
export function makeRng(seed: string, salt = 0): () => number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 1676136261 >>> 0);
  }
  h = (h ^ (salt >>> 0)) >>> 0;
  return mulberry32(h || 0x9e3779b9);
}

/**
 * ADSR-lite envelope: instant-ish attack, then an exponential fall to silence.
 * Times are absolute and clamped so automation can never be scheduled in the past.
 */
function envelope(g: AudioParam, t0: number, peak: number, attack: number, decay: number): void {
  const p = Math.max(SILENT, peak);
  const atk = Math.max(0.0005, attack);
  const dec = Math.max(0.005, decay);
  g.cancelScheduledValues(t0);
  g.setValueAtTime(SILENT, t0);
  g.linearRampToValueAtTime(p, t0 + atk);
  g.exponentialRampToValueAtTime(SILENT, t0 + atk + dec);
}

// ---------------------------------------------------------------------------
// Cached resources (one set per AudioContext)
// ---------------------------------------------------------------------------

const PULSE_CACHE = new WeakMap<BaseAudioContext, Map<number, PeriodicWave>>();
const NOISE_CACHE = new WeakMap<BaseAudioContext, AudioBuffer>();
const HARMONICS = 32;
const NOISE_SECONDS = 2;

/**
 * Band-limited pulse of a given duty cycle, cached per context and per duty.
 * A 50% duty is a square wave, 12.5% is the thin NES "pew".
 */
export function pulseWave(ctx: BaseAudioContext, duty: DutyCycle): PeriodicWave {
  let byDuty = PULSE_CACHE.get(ctx);
  if (!byDuty) {
    byDuty = new Map<number, PeriodicWave>();
    PULSE_CACHE.set(ctx, byDuty);
  }
  const cached = byDuty.get(duty);
  if (cached) return cached;

  const real = new Float32Array(HARMONICS + 1);
  const imag = new Float32Array(HARMONICS + 1);
  for (let n = 1; n <= HARMONICS; n++) {
    real[n] = (2 / (n * Math.PI)) * Math.sin(n * Math.PI * duty);
  }
  const wave = ctx.createPeriodicWave(real, imag, { disableNormalization: false });
  byDuty.set(duty, wave);
  return wave;
}

/** Two seconds of deterministic white noise, shared by every noise voice. */
export function noiseBuffer(ctx: BaseAudioContext): AudioBuffer {
  const cached = NOISE_CACHE.get(ctx);
  if (cached) return cached;
  const len = Math.max(1, Math.floor(ctx.sampleRate * NOISE_SECONDS));
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  const rnd = mulberry32(0x5eed1e);
  for (let i = 0; i < len; i++) data[i] = rnd() * 2 - 1;
  NOISE_CACHE.set(ctx, buf);
  return buf;
}

// ---------------------------------------------------------------------------
// Voice kit
// ---------------------------------------------------------------------------

export interface SquareOpts {
  /** Pulse width; defaults to 0.5 (square). */
  duty?: DutyCycle;
  /** Static offset in cents. */
  detune?: number;
  /** Vibrato LFO rate in Hz; 0/undefined disables it. */
  vibrato?: number;
  /** Vibrato depth in cents (defaults to 10). */
  vibratoDepth?: number;
  /** Slide the frequency down/up to this value across the note. */
  slideTo?: number;
  /** Attack in seconds (default 0.004). */
  attack?: number;
  /** Decay in seconds (default: everything left of `dur` after the attack). */
  decay?: number;
}

/**
 * Pulse-wave voice with a pitch envelope. This is the workhorse: shots, UI
 * blips, buzzes and the classic descending "pew" are all this plus a frequency ramp.
 */
export function square(rc: RecipeCtx, freq: number, dur: number, gain: number, opts: SquareOpts = {}): void {
  const { ctx, dest } = rc;
  const t0 = Math.max(rc.time, ctx.currentTime);
  const attack = opts.attack ?? 0.004;
  const decay = opts.decay ?? Math.max(0.01, dur - attack);
  const tEnd = t0 + attack + decay;

  const osc = ctx.createOscillator();
  osc.setPeriodicWave(pulseWave(ctx, opts.duty ?? 0.5));
  osc.frequency.setValueAtTime(clampHz(freq), t0);
  if (opts.slideTo !== undefined) {
    osc.frequency.exponentialRampToValueAtTime(clampHz(opts.slideTo), t0 + Math.max(0.01, dur));
  }
  if (opts.detune) osc.detune.setValueAtTime(clamp(opts.detune, -2400, 2400), t0);

  if (opts.vibrato && opts.vibrato > 0) {
    // A slow sine LFO on `detune` (cents) — cheaper than modulating frequency
    // and it leaves the frequency ramp intact.
    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.setValueAtTime(clampHz(opts.vibrato), t0);
    const depth = ctx.createGain();
    depth.gain.setValueAtTime(clamp(opts.vibratoDepth ?? 10, 0, 2400), t0);
    lfo.connect(depth);
    depth.connect(osc.detune);
    lfo.start(t0);
    lfo.stop(tEnd + 0.02);
  }

  const g = ctx.createGain();
  envelope(g.gain, t0, gain, attack, decay);
  osc.connect(g);
  g.connect(dest);
  osc.start(t0);
  osc.stop(tEnd + 0.02);
}

export interface TriangleOpts {
  /** Slide the frequency to this value across the note. */
  slideTo?: number;
  /** Attack in seconds (default 0.004). */
  attack?: number;
  /** Decay in seconds (default: everything left of `dur` after the attack). */
  decay?: number;
  /** Static offset in cents. */
  detune?: number;
}

/** Triangle voice — the bass/lead workhorse: soft, no aliasing grit, cheap. */
export function triangle(rc: RecipeCtx, freq: number, dur: number, gain: number, opts: TriangleOpts = {}): void {
  const { ctx, dest } = rc;
  const t0 = Math.max(rc.time, ctx.currentTime);
  const attack = opts.attack ?? 0.004;
  const decay = opts.decay ?? Math.max(0.01, dur - attack);
  const tEnd = t0 + attack + decay;

  const osc = ctx.createOscillator();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(clampHz(freq), t0);
  if (opts.slideTo !== undefined) {
    osc.frequency.exponentialRampToValueAtTime(clampHz(opts.slideTo), t0 + Math.max(0.01, dur));
  }
  if (opts.detune) osc.detune.setValueAtTime(clamp(opts.detune, -2400, 2400), t0);

  const g = ctx.createGain();
  envelope(g.gain, t0, gain, attack, decay);
  osc.connect(g);
  g.connect(dest);
  osc.start(t0);
  osc.stop(tEnd + 0.02);
}

export interface NoiseOpts {
  /** Biquad type; defaults to 'lowpass'. */
  filterType?: BiquadFilterType;
  /** Cutoff at the start of the burst (default 4000). */
  freqFrom?: number;
  /** Cutoff at the end of the burst (default 400). */
  freqTo?: number;
  /** Resonance; high Q turns filtered noise into a "whistle". */
  Q?: number;
  /** Attack in seconds (default 0.002 — noise percussive attacks must be fast). */
  attack?: number;
  /** Decay in seconds (default: everything left of `dur` after the attack). */
  decay?: number;
}

/** Filtered noise burst from the shared buffer — percussion, explosions, whooshes. */
export function noise(rc: RecipeCtx, dur: number, gain: number, opts: NoiseOpts = {}): void {
  const { ctx, dest } = rc;
  const t0 = Math.max(rc.time, ctx.currentTime);
  const attack = opts.attack ?? 0.002;
  const decay = opts.decay ?? Math.max(0.01, dur - attack);
  const tEnd = t0 + attack + decay;

  const src = ctx.createBufferSource();
  src.buffer = noiseBuffer(ctx);
  src.loop = true;
  const buf = src.buffer;
  src.start(t0, buf ? rc.rng() * Math.max(0, buf.duration - dur - 0.01) : 0);

  const filter = ctx.createBiquadFilter();
  filter.type = opts.filterType ?? 'lowpass';
  filter.Q.setValueAtTime(clamp(opts.Q ?? 1, 0.0001, 24), t0);
  const from = clampHz(opts.freqFrom ?? 4000);
  const to = clampHz(opts.freqTo ?? 400);
  filter.frequency.setValueAtTime(from, t0);
  filter.frequency.exponentialRampToValueAtTime(to, t0 + Math.max(0.01, dur));

  const g = ctx.createGain();
  envelope(g.gain, t0, gain, attack, decay);
  src.connect(filter);
  filter.connect(g);
  g.connect(dest);
  src.stop(tEnd + 0.02);
}

export interface SweepOpts {
  /** Waveform for the sweep; defaults to 'square'. */
  type?: OscillatorType;
  /** Duty, only used when `type` is 'square'. */
  duty?: DutyCycle;
  /** Attack in seconds (default 0.004). */
  attack?: number;
}

/** Pitch sweep between two frequencies — the shmup "pew" in one call. */
export function sweep(
  rc: RecipeCtx,
  freqFrom: number,
  freqTo: number,
  dur: number,
  gain: number,
  opts: SweepOpts = {},
): void {
  const { ctx, dest } = rc;
  const t0 = Math.max(rc.time, ctx.currentTime);
  const attack = opts.attack ?? 0.004;
  const decay = Math.max(0.01, dur - attack);
  const tEnd = t0 + attack + decay;

  const osc = ctx.createOscillator();
  const type = opts.type ?? 'square';
  if (type === 'square') osc.setPeriodicWave(pulseWave(ctx, opts.duty ?? 0.25));
  else osc.type = type;
  osc.frequency.setValueAtTime(clampHz(freqFrom), t0);
  osc.frequency.exponentialRampToValueAtTime(clampHz(freqTo), t0 + Math.max(0.01, dur));

  const g = ctx.createGain();
  envelope(g.gain, t0, gain, attack, decay);
  osc.connect(g);
  g.connect(dest);
  osc.start(t0);
  osc.stop(tEnd + 0.02);
}

export interface ArpOpts {
  /** Use triangle instead of a pulse. */
  triangleWave?: boolean;
  /** Per-note slide target, relative to each note. */
  slideRatio?: number;
  /** Attack per note (default 0.004). */
  attack?: number;
}

/**
 * Run a note sequence at a fixed step. A value of 0 (or any non-positive
 * number) is a rest, which lets patterns be written as plain arrays.
 */
export function arp(
  rc: RecipeCtx,
  notes: readonly number[],
  stepDur: number,
  gain: number,
  duty: DutyCycle = 0.5,
  opts: ArpOpts = {},
): void {
  const step = Math.max(0.01, stepDur);
  for (let i = 0; i < notes.length; i++) {
    const f = notes[i];
    if (!(f > 0)) continue;
    const at: RecipeCtx = { ...rc, time: rc.time + i * step };
    const slideTo = opts.slideRatio ? f * opts.slideRatio : undefined;
    if (opts.triangleWave) triangle(at, f, step * 0.92, gain, { attack: opts.attack, slideTo });
    else square(at, f, step * 0.92, gain, { duty, attack: opts.attack, slideTo });
  }
}

export interface NoiseSweepHitOpts {
  /** Total length of the burst. */
  dur: number;
  /** Peak amplitude of the noise layer. */
  gain: number;
  /** Cutoff at the start of the burst (default 2800). */
  freqFrom?: number;
  /** Cutoff at the end of the burst (default 180). */
  freqTo?: number;
  /** Filter resonance (default 1.1). */
  Q?: number;
  /** Descending square "body" start frequency (default 420); 0 disables it. */
  pitchFrom?: number;
  /** Descending square "body" end frequency (default 90). */
  pitchTo?: number;
  /** Sub-thump start frequency in Hz (default 150); 0 disables it. */
  sub?: number;
  /** Sub-thump sweep target and length multiplier. */
  subTo?: number;
  subDur?: number;
  /** Extra low rumble layer for big explosions. */
  rumble?: boolean;
  rumbleDur?: number;
}

/**
 * The shared explosion body: noise with a collapsing cutoff + a descending
 * square + a sub thump. Small/medium/large and boss_death all tune this rather
 * than re-deriving the layering, which is what keeps them recognisably related.
 */
export function noiseSweepHit(rc: RecipeCtx, opts: NoiseSweepHitOpts): void {
  const dur = Math.max(0.05, opts.dur);
  const gain = Math.max(SILENT, opts.gain);
  noise(rc, dur, gain * 0.9, {
    filterType: 'lowpass',
    freqFrom: opts.freqFrom ?? 2800,
    freqTo: opts.freqTo ?? 180,
    Q: opts.Q ?? 1.1,
  });
  if (opts.pitchFrom !== 0) {
    square(rc, opts.pitchFrom ?? 420, dur * 0.7, gain * 0.55, {
      duty: 0.25,
      slideTo: opts.pitchTo ?? 90,
      attack: 0.003,
    });
  }
  if (opts.sub !== 0) {
    const subDur = opts.subDur ?? dur * 0.8;
    triangle(rc, opts.sub ?? 150, subDur, gain * 0.8, { slideTo: opts.subTo ?? (opts.sub ?? 150) * 0.45, attack: 0.006 });
  }
  if (opts.rumble) {
    const rDur = opts.rumbleDur ?? dur * 1.2;
    noise({ ...rc, time: rc.time + dur * 0.25 }, rDur, gain * 0.5, {
      filterType: 'lowpass',
      freqFrom: 260,
      freqTo: 55,
      Q: 0.7,
      attack: rDur * 0.2,
    });
  }
}

// ---------------------------------------------------------------------------
// Recipe-local conveniences
// ---------------------------------------------------------------------------

/** Apply the caller's pitch multiplier to a recipe-local frequency. */
function hz(rc: RecipeCtx, f: number): number {
  return f * clamp(rc.pitch, 0.25, 4);
}

/** Apply the caller's gain multiplier to a recipe-local amplitude. */
function amp(rc: RecipeCtx, g: number): number {
  return g * clamp(rc.gain, 0, 4);
}

/** Derive a context shifted forward in time (for layered events). */
function at(rc: RecipeCtx, offset: number): RecipeCtx {
  return { ...rc, time: rc.time + offset };
}

// ---------------------------------------------------------------------------
// The recipes
// ---------------------------------------------------------------------------

export const sfxRecipes: Record<SfxName, SfxRecipe> = {
  // --- Player shots --------------------------------------------------------
  shoot_l1: (rc) => {
    square(rc, hz(rc, 880), 0.06, amp(rc, 0.32), { duty: 0.25, slideTo: hz(rc, 620), attack: 0.001 });
  },

  shoot_l2: (rc) => {
    // A touch lower and a hair off-tune against itself for a "dirty" blaster.
    square(rc, hz(rc, 720), 0.07, amp(rc, 0.3), { duty: 0.25, slideTo: hz(rc, 540), attack: 0.001 });
    square(rc, hz(rc, 720), 0.07, amp(rc, 0.16), { duty: 0.25, detune: -9, slideTo: hz(rc, 540), attack: 0.001 });
  },

  shoot_l3: (rc) => {
    // Third weapon: fundamental plus an octave layer, so it reads as "stronger".
    square(rc, hz(rc, 640), 0.08, amp(rc, 0.3), { duty: 0.5, slideTo: hz(rc, 430), attack: 0.001 });
    square(rc, hz(rc, 1280), 0.06, amp(rc, 0.18), { duty: 0.25, slideTo: hz(rc, 860), attack: 0.001 });
    square(rc, hz(rc, 1920), 0.035, amp(rc, 0.07), { duty: 0.12, attack: 0.001 });
  },

  // --- Sustained laser (owned by Synth's dedicated voice) ------------------
  laser_start: () => {
    /* Handled by Synth.startLaser(): a persistent oscillator, not a one-shot. */
  },
  laser_loop_stop: () => {
    /* Handled by Synth.stopLaser(). */
  },
  laser_tick: () => {
    /* Handled by Synth.laserTick(): rate-limited per-tick zap. */
  },

  // --- Impacts -------------------------------------------------------------
  hit: (rc) => {
    square(rc, hz(rc, 2200), 0.03, amp(rc, 0.26), { duty: 0.12, slideTo: hz(rc, 1500), attack: 0.0008 });
    noise(rc, 0.04, amp(rc, 0.12), { filterType: 'highpass', freqFrom: 3000, freqTo: 6000, Q: 0.8 });
  },

  hit_player: (rc) => {
    // Noticeably heavier: long descending body, plus crunch.
    square(rc, hz(rc, 520), 0.3, amp(rc, 0.45), { duty: 0.5, slideTo: hz(rc, 110), attack: 0.002 });
    noise(rc, 0.26, amp(rc, 0.3), { filterType: 'lowpass', freqFrom: 2600, freqTo: 200, Q: 1.2 });
    triangle(rc, hz(rc, 120), 0.4, amp(rc, 0.3), { slideTo: hz(rc, 48), attack: 0.01 });
  },

  // --- Explosions ----------------------------------------------------------
  explode_small: (rc) => {
    noiseSweepHit(rc, { dur: 0.28, gain: amp(rc, 0.45), freqFrom: 2600, freqTo: 300, pitchFrom: 420, pitchTo: 100, sub: 170, subTo: 70 });
  },

  explode_medium: (rc) => {
    noiseSweepHit(rc, { dur: 0.5, gain: amp(rc, 0.6), freqFrom: 3400, freqTo: 200, pitchFrom: 380, pitchTo: 72, sub: 130, subTo: 50, rumble: true, rumbleDur: 0.55 });
    // A couple of debris ticks so it does not read as a plain thump.
    noise(at(rc, 0.09), 0.07, amp(rc, 0.14), { filterType: 'highpass', freqFrom: 2600, freqTo: 1200, Q: 1.4 });
    noise(at(rc, 0.19), 0.06, amp(rc, 0.09), { filterType: 'highpass', freqFrom: 3400, freqTo: 1600, Q: 1.4 });
  },

  explode_large: (rc) => {
    noiseSweepHit(rc, { dur: 0.95, gain: amp(rc, 0.8), freqFrom: 4200, freqTo: 110, pitchFrom: 320, pitchTo: 44, sub: 110, subTo: 34, rumble: true, rumbleDur: 1.4 });
    // Tail: a second, quieter bloom as the smoke clears.
    noise(at(rc, 0.22), 0.8, amp(rc, 0.2), { filterType: 'lowpass', freqFrom: 900, freqTo: 90, Q: 0.9, attack: 0.18 });
    noise(at(rc, 0.14), 0.1, amp(rc, 0.16), { filterType: 'highpass', freqFrom: 4000, freqTo: 1400, Q: 1.3 });
  },

  // --- Pickups -------------------------------------------------------------
  powerup: (rc) => {
    // Fast major triad, low to high.
    arp(rc, [hz(rc, 523.25), hz(rc, 659.25), hz(rc, 783.99), hz(rc, 1046.5)], 0.055, amp(rc, 0.28), 0.5);
    noise(at(rc, 0.12), 0.2, amp(rc, 0.06), { filterType: 'highpass', freqFrom: 5000, freqTo: 9000, Q: 0.7, attack: 0.04 });
  },

  heal: (rc) => {
    // Soft two-note rise; triangle keeps it gentle instead of "gamey".
    triangle(rc, hz(rc, 440), 0.18, amp(rc, 0.22), { slideTo: hz(rc, 494), attack: 0.02 });
    triangle(at(rc, 0.12), hz(rc, 659), 0.34, amp(rc, 0.2), { attack: 0.03 });
  },

  gold_ring: (rc) => {
    // Bell-like: triangle fundamental with a short decay plus an inharmonic top.
    triangle(rc, hz(rc, 1318.5), 0.5, amp(rc, 0.24), { attack: 0.002 });
    triangle(rc, hz(rc, 1975.5), 0.28, amp(rc, 0.13), { attack: 0.002 });
    square(rc, hz(rc, 2637), 0.1, amp(rc, 0.06), { duty: 0.12 });
  },

  // --- Heavy weapons -------------------------------------------------------
  bomb: (rc) => {
    // Long sweep down + sub drop: the screen-clearing screen shake in sound form.
    noise(rc, 0.9, amp(rc, 0.7), { filterType: 'lowpass', freqFrom: 5200, freqTo: 90, Q: 1.3 });
    sweep(rc, hz(rc, 240), hz(rc, 40), 0.8, amp(rc, 0.4), { type: 'triangle' });
    triangle(rc, hz(rc, 90), 1.1, amp(rc, 0.35), { slideTo: hz(rc, 28), attack: 0.05 });
    noise(at(rc, 0.05), 0.5, amp(rc, 0.25), { filterType: 'lowpass', freqFrom: 700, freqTo: 70, Q: 0.8, attack: 0.1 });
  },

  missile_launch: (rc) => {
    // Rising filter + rising pitch = whoosh going away from the ship.
    noise(rc, 0.45, amp(rc, 0.35), { filterType: 'bandpass', freqFrom: 320, freqTo: 4200, Q: 1.1, attack: 0.03 });
    sweep(rc, hz(rc, 180), hz(rc, 720), 0.4, amp(rc, 0.22), { type: 'sawtooth', attack: 0.02 });
    noise(at(rc, 0.42), 0.3, amp(rc, 0.14), { filterType: 'lowpass', freqFrom: 1400, freqTo: 180, Q: 0.9 });
  },

  // --- Movement / heat -----------------------------------------------------
  dash: (rc) => {
    sweep(rc, hz(rc, 420), hz(rc, 1600), 0.13, amp(rc, 0.24), { duty: 0.25, attack: 0.003 });
    noise(rc, 0.09, amp(rc, 0.14), { filterType: 'highpass', freqFrom: 2200, freqTo: 8000, Q: 0.7 });
  },

  overheat: (rc) => {
    // Harsh: thin duty + detune wobble + a hard gate, three times.
    for (let i = 0; i < 3; i++) {
      square(at(rc, i * 0.16), hz(rc, 118), 0.13, amp(rc, 0.26), {
        duty: 0.12,
        detune: i % 2 === 0 ? 16 : -16,
        vibrato: 22,
        vibratoDepth: 26,
        attack: 0.003,
      });
    }
    noise(rc, 0.42, amp(rc, 0.12), { filterType: 'bandpass', freqFrom: 1800, freqTo: 900, Q: 3 });
  },

  charge_l2: (rc) => {
    arp(rc, [hz(rc, 440), hz(rc, 554.4), hz(rc, 659.3)], 0.05, amp(rc, 0.24), 0.25);
  },

  charge_l3: (rc) => {
    // Brighter and faster, with a shimmer on top.
    arp(rc, [hz(rc, 659.3), hz(rc, 831.6), hz(rc, 987.8), hz(rc, 1318.5)], 0.04, amp(rc, 0.26), 0.5);
    arp(at(rc, 0.16), [hz(rc, 1318.5), hz(rc, 1760)], 0.035, amp(rc, 0.12), 0.12);
  },

  multiplier_max: (rc) => {
    // Triumphant stacked chord: root/3rd/5th/octave, doubled for weight.
    arp(rc, [hz(rc, 523.3), hz(rc, 659.3), hz(rc, 784), hz(rc, 1046.5)], 0.035, amp(rc, 0.26), 0.5);
    arp(at(rc, 0.14), [hz(rc, 523.3), hz(rc, 659.3), hz(rc, 784), hz(rc, 1046.5)], 0.035, amp(rc, 0.16), 0.25);
    noise(at(rc, 0.14), 0.5, amp(rc, 0.08), { filterType: 'highpass', freqFrom: 6000, freqTo: 11000, Q: 0.6, attack: 0.06 });
  },

  // --- Waves / bosses ------------------------------------------------------
  wave_clear: (rc) => {
    arp(rc, [hz(rc, 659.3), hz(rc, 784), hz(rc, 987.8), hz(rc, 1318.5)], 0.08, amp(rc, 0.26), 0.5);
    square(at(rc, 0.34), hz(rc, 1318.5), 0.28, amp(rc, 0.14), { duty: 0.25, vibrato: 6, vibratoDepth: 8 });
  },

  boss_warn: (rc) => {
    // Three low alarm beeps, each a touch higher than the last.
    for (let i = 0; i < 3; i++) {
      const f = hz(rc, 104 + i * 5);
      square(at(rc, i * 0.22), f, 0.15, amp(rc, 0.3), { duty: 0.5, attack: 0.01 });
      square(at(rc, i * 0.22), f * 2, 0.15, amp(rc, 0.12), { duty: 0.25, attack: 0.01 });
    }
    noise(at(rc, 0.66), 0.2, amp(rc, 0.08), { filterType: 'lowpass', freqFrom: 500, freqTo: 120, Q: 0.8, attack: 0.03 });
  },

  boss_phase: (rc) => {
    // Tense rising stab: sub swell + noise riser + a dissonant top stab.
    triangle(rc, hz(rc, 60), 0.7, amp(rc, 0.35), { slideTo: hz(rc, 150), attack: 0.08 });
    noise(rc, 0.55, amp(rc, 0.2), { filterType: 'bandpass', freqFrom: 300, freqTo: 5200, Q: 1.4, attack: 0.2 });
    sweep(at(rc, 0.36), hz(rc, 220), hz(rc, 900), 0.28, amp(rc, 0.24), { type: 'sawtooth', attack: 0.01 });
    square(at(rc, 0.42), hz(rc, 1568), 0.2, amp(rc, 0.1), { duty: 0.12 });
  },

  boss_death: (rc) => {
    // Multi-stage destruction: stuttering secondary blasts into one long boom.
    const stages = [0.34, 0.28, 0.24, 0.2, 0.16];
    let t = 0;
    for (let i = 0; i < stages.length; i++) {
      const g = stages[i];
      noiseSweepHit(at(rc, t), {
        dur: 0.34,
        gain: amp(rc, g),
        freqFrom: 3200 - i * 300,
        freqTo: 200,
        pitchFrom: 380 - i * 30,
        pitchTo: 70,
        sub: 150 - i * 14,
        subTo: 50,
      });
      t += 0.13 + i * 0.015;
    }
    noiseSweepHit(at(rc, t + 0.1), {
      dur: 1.3,
      gain: amp(rc, 0.85),
      freqFrom: 4600,
      freqTo: 90,
      pitchFrom: 300,
      pitchTo: 34,
      sub: 90,
      subTo: 26,
      rumble: true,
      rumbleDur: 1.6,
    });
    // Final white-hot sparkle so the kill reads as an achievement.
    square(at(rc, t + 1.0), hz(rc, 2400), 0.35, amp(rc, 0.1), { duty: 0.12, slideTo: hz(rc, 400) });
  },

  victory: (rc) => {
    arp(rc, [hz(rc, 523.3), hz(rc, 659.3), hz(rc, 784), hz(rc, 1046.5), hz(rc, 1318.5)], 0.1, amp(rc, 0.28), 0.5);
    arp(at(rc, 0.5), [hz(rc, 1046.5), hz(rc, 1318.5), hz(rc, 1568), hz(rc, 2093)], 0.11, amp(rc, 0.24), 0.5);
    arp(at(rc, 1.0), [hz(rc, 523.3), hz(rc, 659.3), hz(rc, 784), hz(rc, 1046.5)], 0.09, amp(rc, 0.2), 0.25);
    noise(at(rc, 1.0), 0.9, amp(rc, 0.07), { filterType: 'highpass', freqFrom: 7000, freqTo: 12000, Q: 0.6, attack: 0.1 });
  },

  game_over: (rc) => {
    // Slow descent through a minor key, ending on a low held note.
    arp(rc, [hz(rc, 440), hz(rc, 392), hz(rc, 349.2), hz(rc, 311.1)], 0.22, amp(rc, 0.26), 0.25, { triangleWave: true });
    arp(at(rc, 0.9), [hz(rc, 261.6), hz(rc, 233.1)], 0.26, amp(rc, 0.2), 0.5, { triangleWave: true });
    triangle(at(rc, 1.4), hz(rc, 130.8), 1.0, amp(rc, 0.22), { slideTo: hz(rc, 110), attack: 0.05 });
  },

  // --- UI ------------------------------------------------------------------
  ui_move: (rc) => {
    square(rc, hz(rc, 1200), 0.03, amp(rc, 0.18), { duty: 0.25, attack: 0.001 });
  },

  ui_select: (rc) => {
    square(rc, hz(rc, 880), 0.045, amp(rc, 0.2), { duty: 0.25, attack: 0.001 });
    square(at(rc, 0.05), hz(rc, 1320), 0.09, amp(rc, 0.2), { duty: 0.25, attack: 0.001 });
  },

  ui_pause: (rc) => {
    square(rc, hz(rc, 700), 0.11, amp(rc, 0.2), { duty: 0.25, slideTo: hz(rc, 340) });
  },

  perfect: (rc) => {
    // Bright ascending sparkle with a little seeded spread so repeats feel alive.
    const base = hz(rc, 1318.5);
    const steps = [0, 0.045, 0.09, 0.135];
    for (let i = 0; i < steps.length; i++) {
      const f = base * Math.pow(2, i / 12 + (rc.rng() - 0.5) * 0.01);
      square(at(rc, steps[i]), f, 0.12, amp(rc, 0.16 - i * 0.015), { duty: 0.12 });
    }
    noise(rc, 0.25, amp(rc, 0.07), { filterType: 'highpass', freqFrom: 8000, freqTo: 13000, Q: 0.6, attack: 0.02 });
  },
};

// ---------------------------------------------------------------------------
// Voice budget
// ---------------------------------------------------------------------------

/**
 * Nominal length of each one-shot, used by `Synth` to decide when a voice slot
 * is free again and to cap how many sounds may overlap. Purely advisory: a stale
 * number only costs a slightly early "slot available".
 */
export const SFX_DURATION: Record<SfxName, number> = {
  shoot_l1: 0.08,
  shoot_l2: 0.1,
  shoot_l3: 0.12,
  laser_start: 0.08,
  laser_loop_stop: 0.16,
  laser_tick: 0.05,
  hit: 0.06,
  hit_player: 0.45,
  explode_small: 0.4,
  explode_medium: 0.7,
  explode_large: 1.5,
  powerup: 0.35,
  heal: 0.5,
  gold_ring: 0.6,
  bomb: 1.3,
  missile_launch: 0.65,
  dash: 0.2,
  overheat: 0.55,
  charge_l2: 0.3,
  charge_l3: 0.5,
  multiplier_max: 0.9,
  wave_clear: 0.7,
  boss_warn: 0.8,
  boss_phase: 0.8,
  boss_death: 2.4,
  victory: 1.9,
  game_over: 2.4,
  ui_move: 0.06,
  ui_select: 0.15,
  ui_pause: 0.16,
  perfect: 0.4,
};
