/**
 * VOID HUNTER 3D — recorded OST playback.
 *
 * The rest of the game's audio is synthesized live (see `Synth.ts`). This is
 * the exception: the in-game track is a real recording, and the only reason it
 * can live inside the single-file HTML is that Vite inlines the Opus file as a
 * `data:` URI (`build.assetsInlineLimit` is 12 MB in `vite.config.ts`).
 *
 * Signal flow
 *   track source -> track gain -> bgmBus -> lowpass (pause) -> master -> limiter
 *
 * The track goes through the SAME `bgmBus` as the synth patterns, so the pause
 * lowpass, the master volume and the mute all apply to it unchanged.
 *
 * Two buffers, one decode:
 *   'full' — the whole 6:02 recording, for gameplay and boss.
 *   'loop' — the first 24 seconds, for title / victory / game-over.
 *
 * Both get a 30 ms fade at their edges. A 24 s cut of a six-minute track is
 * not phase-continuous, and an unfaded loop clicks audibly at the seam; fading
 * the edges to silence makes the join inaudible.
 *
 * Memory note: `decodeAudioData` expands the 6.3 MB Opus into a float32
 * AudioBuffer — 6:02 x 48 kHz x 2 channels x 4 bytes is about 139 MB of RAM.
 * That is why the decode is kicked off while the title screen is up rather
 * than when gameplay starts: by the time the player presses start, the buffer
 * is ready and the music begins without a hitch.
 */
import ostUrl from '../../OST/breathe-rave.opus';

/** Track level relative to the synth BGM. A full mix would swamp the SFX. */
const TRACK_GAIN = 0.6;

/** Length of the short loop used by the menus, in seconds. */
const LOOP_SECONDS = 24;

/** Fade applied at a loop seam, in seconds. */
const SEAM_FADE_S = 0.03;

/** Ramp applied when the source is swapped, so the cut does not click. */
const SOURCE_FADE_S = 0.03;

/** Fade applied when the track starts, so it eases in over the synth. */
const TRACK_FADE_IN_S = 0.25;

/** Which recording the track should play. */
export type TrackSource = 'full' | 'loop';

/** Ramp a buffer's head up from silence. */
function fadeHead(buf: AudioBuffer, samples: number): void {
  const n = Math.min(samples, Math.floor(buf.length / 2));
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < n; i++) d[i] *= i / n;
  }
}

/** Ramp a buffer's tail down to silence. */
function fadeTail(buf: AudioBuffer, samples: number): void {
  const n = Math.min(samples, Math.floor(buf.length / 2));
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < n; i++) d[d.length - 1 - i] *= i / n;
  }
}

/**
 * Decode a `data:` URI into bytes.
 *
 * `atob` rather than `fetch`: a `fetch` on a `data:` URI is fine in a normal
 * page but adds a promise and a CORS-shaped code path for no benefit, and this
 * has to work identically under `file://`.
 */
function dataUriToBytes(uri: string): Uint8Array {
  const comma = uri.indexOf(',');
  if (comma < 0) throw new Error('not a data URI');
  const b64 = uri.slice(comma + 1);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/**
 * The Opus payload, decoded to bytes ONCE, at module load.
 *
 * Doing it here instead of inside the unlock gesture keeps ~28 MB of string
 * and array churn off the click that starts the game: atob plus a 6.5 M
 * iteration loop is tens of milliseconds of main thread, and the unlock
 * handler runs inside the user's click.
 */
const OST_BYTES = dataUriToBytes(ostUrl);

export class TrackPlayer {
  private buffer: AudioBuffer | null = null;
  private loopBuffer: AudioBuffer | null = null;
  private source: AudioBufferSourceNode | null = null;
  private sourceKind: TrackSource | null = null;
  private requestedSource: TrackSource = 'full';
  private gain: GainNode | null = null;
  private ctx: AudioContext | null = null;
  private dest: AudioNode | null = null;
  private decodePromise: Promise<void> | null = null;
  private failed = false;
  /** Set while the track should be sounding; the source starts as soon as the
   *  decode lands, so a late decode does not leave the game silent. */
  private wanted = false;

  /**
   * @param onFailure Called once if the track cannot be decoded — a browser
   *   without Opus support, for instance — so the caller can fall back.
   * @param onStart Called when a source actually starts playing, so the
   *   caller can hand the BGM over from whatever was covering for it.
   */
  constructor(
    private readonly onFailure: () => void = () => {},
    private readonly onStart: () => void = () => {},
  ) {}

  /** True once BOTH buffers exist and the track can be played. */
  get ready(): boolean {
    return this.buffer !== null && this.loopBuffer !== null;
  }

  /** True while the decode is in flight. */
  get decoding(): boolean {
    return this.decodePromise !== null && !this.ready && !this.failed;
  }

  /** True when the decode failed — the caller falls back to the synth BGM. */
  get broken(): boolean {
    return this.failed;
  }

  /** True while the loop is actually running. */
  get playing(): boolean {
    return this.source !== null;
  }

  /** The recording currently playing, or null when silent. */
  get currentSource(): TrackSource | null {
    return this.sourceKind;
  }

  /**
   * Decode the track. Safe to call more than once; the decode happens once.
   * Kicked off from `Synth.unlock()` so it overlaps with the title screen.
   */
  prepare(ctx: AudioContext): void {
    if (this.decodePromise || this.failed) return;
    this.decodePromise = (async () => {
      try {
        // `decodeAudioData` detaches the buffer it is given, and these bytes
        // are never decoded twice, so there is no reason to copy them first.
        const full = await ctx.decodeAudioData(OST_BYTES.buffer as ArrayBuffer);
        // The full recording loops back to its own start, so BOTH ends have to
        // reach silence for that join to be inaudible.
        const fade = Math.floor(SEAM_FADE_S * full.sampleRate);
        fadeHead(full, fade);
        fadeTail(full, fade);
        this.buffer = full;
        const loop = this.buildLoop(ctx, full, fade);
        if (!loop) throw new Error('loop buffer could not be built');
        this.loopBuffer = loop;
      } catch {
        this.failed = true;
        this.buffer = null;
        this.loopBuffer = null;
        this.onFailure();
      }
      this.startIfReady();
    })();
  }

  /**
   * The first `LOOP_SECONDS` of the recording, with its tail faded so the
   * 24 s -> 0 s join lands in silence. The head fade is inherited from the
   * full buffer it was copied from.
   */
  private buildLoop(ctx: AudioContext, full: AudioBuffer, fade: number): AudioBuffer | null {
    const len = Math.min(full.length, Math.floor(LOOP_SECONDS * full.sampleRate));
    if (len <= 0) return null;
    const out = ctx.createBuffer(full.numberOfChannels, len, full.sampleRate);
    for (let c = 0; c < full.numberOfChannels; c++) {
      out.copyToChannel(full.getChannelData(c).subarray(0, len), c);
    }
    fadeTail(out, fade);
    return out;
  }

  /**
   * Start (or keep) the loop playing into `dest`.
   *
   * Idempotent for the SAME source: calling it again does not restart the
   * music, so an unpause does not rewind it. A DIFFERENT source restarts —
   * switching between the menu loop and the full track has to change buffer.
   */
  play(ctx: AudioContext, dest: AudioNode, source: TrackSource): void {
    this.ctx = ctx;
    this.dest = dest;
    this.wanted = true;
    if (this.source && this.sourceKind !== source) this.stopSource(true);
    this.requestedSource = source;
    this.startIfReady();
  }

  /** Stop the loop and release the source. */
  stop(): void {
    this.wanted = false;
    this.stopSource(true);
  }

  /** Drop the decoded buffers. They are ~148 MB of float32 samples. */
  release(): void {
    this.stopSource();
    this.buffer = null;
    this.loopBuffer = null;
  }

  /**
   * Release the source. With `fade`, the gain ramps to zero first so a source
   * swap does not click.
   */
  private stopSource(fade = false): void {
    const src = this.source;
    const gain = this.gain;
    this.source = null;
    this.sourceKind = null;
    this.gain = null;
    if (!src) {
      if (gain) {
        try {
          gain.disconnect();
        } catch {
          /* already detached */
        }
      }
      return;
    }
    if (fade && gain && this.ctx) {
      const now = this.ctx.currentTime;
      try {
        gain.gain.cancelScheduledValues(now);
        gain.gain.setValueAtTime(gain.gain.value, now);
        gain.gain.linearRampToValueAtTime(0, now + SOURCE_FADE_S);
        src.stop(now + SOURCE_FADE_S);
        src.onended = () => {
          try {
            src.disconnect();
          } catch {
            /* already detached */
          }
          try {
            gain.disconnect();
          } catch {
            /* already detached */
          }
        };
        return;
      } catch {
        /* fall through to the hard stop */
      }
    }
    try {
      src.stop();
    } catch {
      /* already stopped */
    }
    try {
      src.disconnect();
    } catch {
      /* already detached */
    }
    if (gain) {
      try {
        gain.disconnect();
      } catch {
        /* already detached */
      }
    }
  }

  private startIfReady(): void {
    if (!this.wanted || this.source || !this.ctx || !this.dest) return;
    const buffer = this.requestedSource === 'loop' ? this.loopBuffer : this.buffer;
    if (!buffer) return;
    // The gain is kept in a local so the catch below can disconnect the real
    // node even when the failure happens between creating the gain and
    // publishing it to `this.gain`.
    let gain: GainNode | null = null;
    try {
      const g = this.ctx.createGain();
      gain = g;
      // Fade in: the track takes over from the synth patterns that were
      // covering for the decode, and a hard start would punch a hole in the
      // mix.
      const now = this.ctx.currentTime;
      g.gain.setValueAtTime(0, now);
      g.gain.linearRampToValueAtTime(TRACK_GAIN, now + TRACK_FADE_IN_S);
      g.connect(this.dest);

      const src = this.ctx.createBufferSource();
      src.buffer = buffer;
      src.loop = true;
      src.loopStart = 0;
      src.loopEnd = buffer.duration;
      src.connect(g);
      src.start(0);

      this.gain = g;
      this.source = src;
      this.sourceKind = this.requestedSource;
      this.onStart();
    } catch {
      // A track that cannot start must not leave the game silent: hand the
      // BGM back to the synth patterns.
      this.failed = true;
      this.source = null;
      this.sourceKind = null;
      this.gain = null;
      if (gain) {
        try {
          gain.disconnect();
        } catch {
          /* already detached */
        }
      }
      this.onFailure();
    }
  }
}
