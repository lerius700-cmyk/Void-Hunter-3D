# OST loop + audio mix + puntería instantánea — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Los OST de menú pasan a ser un loop de 24 s de la canción; SFX −15% y laser −35%; el morro apunta al mouse sin latencia, los disparos nunca giran, y aparece una mira roja 3D con el cursor del SO oculto.

**Architecture:** `TrackPlayer` pasa a manejar dos buffers (`full` de 6:02 y `loop` de 24 s) sobre un solo decode, con fades en los bordes para que las costuras no cliquen. `Synth` elige el source según el modo BGM y aplica los volúmenes en el bus de SFX y en la voz del laser. El aim deja de suavizarse y el homing de las balas se elimina. Una `Crosshair` nueva (sprite con textura procedural) marca la posición del puntero.

**Tech Stack:** Three.js r160, Web Audio API, Vite 5, TypeScript 5.6, Playwright (harnesses `tools/aim-check.mjs` y `tools/playtest.mjs`). No new dependencies.

## Global Constraints

- `CAMERA_DISTANCE = 60`, `CAMERA_FOV = 42` — sin cambios.
- `SFX_BUS_GAIN = 0.85` (−15%). `LASER_GAIN_SCALE = 0.8` (extra −20% en la voz del laser). Efectivo del laser: `0.85 × 0.8 = 0.68` (−35%).
- Loop de menú: **24 s** exactos. Fade de costura: **30 ms** (`SEAM_FADE_S = 0.03`).
- El deadzone del aim **se mantiene** en `PLAYER_AIM_DEADZONE` (0.875 u).
- Las balas del jugador **nunca** cambian de rumbo. La misil enemiga (`b.style === 4`) sigue homeando.
- La mira aparece **en todas las fases** (incluido el título) mientras el puntero esté dentro de la página.
- Sin dependencias nuevas, sin assets nuevos (la textura de la mira es procedural), sin refactors.
- El proyecto **no tiene repo git**: cada "commit" es `echo "<task> complete, $(date -Iseconds)" >> F:\AI\MM\void-hunter-3d\docs\superpowers\progress.log`.
- Los harnesses usan `tools/browser.mjs` (`launchChromium`) — **no** `chromium.launch` directo, porque la revisión pineada de Playwright puede no estar en la caché local.
- Cada task termina con `npx tsc --noEmit` y `npx vite build` en 0 errores, y con el aim-check de ese task en verde.

---

### Task 1: Loop de 24 s con fades + selección por modo

**Files:**
- Modify: `src/audio/TrackPlayer.ts` (completo — se reescribe el archivo).
- Modify: `src/audio/Synth.ts` (import, `trackSource`, `setBgmMode`, `startBgm`, `bgmPlaying`).

**Interfaces:**
- Consumes: `ostUrl` (data URI del Opus inlineado), `ctx: AudioContext`.
- Produces:
  - `export type TrackSource = 'full' | 'loop'`
  - `TrackPlayer.play(ctx: AudioContext, dest: AudioNode, source: TrackSource): void`
  - `TrackPlayer.get currentSource(): TrackSource | null`
  - `TrackPlayer.get ready(): boolean` (true sólo cuando **ambos** buffers existen)
  - `Synth.get bgmPlaying(): boolean` (true con la pista reproduciendo)

- [ ] **Step 1: Rewrite `src/audio/TrackPlayer.ts`**

Replace the whole file with:

```ts
/**
 * VOID HUNTER 3D — recorded OST playback.
 *
 * The rest of the game's audio is synthesized live (see `Synth.ts`). This is
 * the exception: the in-game track is a real recording, and the only reason it
 * can live inside the single-file HTML is that Vite inlines the Opus file as a
 * `data:` URI (`build.assetsInlineLimit` is 100 MB in `vite.config.ts`).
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
   */
  constructor(private readonly onFailure: () => void = () => {}) {}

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
        const bytes = dataUriToBytes(ostUrl);
        const full = await ctx.decodeAudioData(bytes.slice().buffer as ArrayBuffer);
        // The full recording loops back to its own start, so BOTH ends have to
        // reach silence for that join to be inaudible.
        const fade = Math.floor(SEAM_FADE_S * full.sampleRate);
        fadeHead(full, fade);
        fadeTail(full, fade);
        this.buffer = full;
        this.loopBuffer = this.buildLoop(ctx, full, fade);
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
    if (this.source && this.sourceKind !== source) this.stopSource();
    this.requestedSource = source;
    this.startIfReady();
  }

  /** Stop the loop and release the source. */
  stop(): void {
    this.wanted = false;
    this.stopSource();
  }

  /** Release the source without changing the "wanted" flag. */
  private stopSource(): void {
    const src = this.source;
    this.source = null;
    this.sourceKind = null;
    if (!src) return;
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
    if (this.gain) {
      try {
        this.gain.disconnect();
      } catch {
        /* already detached */
      }
      this.gain = null;
    }
  }

  private startIfReady(): void {
    if (!this.wanted || this.source || !this.ctx || !this.dest) return;
    const buffer = this.requestedSource === 'loop' ? this.loopBuffer : this.buffer;
    if (!buffer) return;
    try {
      const gain = this.ctx.createGain();
      gain.gain.value = TRACK_GAIN;
      gain.connect(this.dest);

      const src = this.ctx.createBufferSource();
      src.buffer = buffer;
      src.loop = true;
      src.loopStart = 0;
      src.loopEnd = buffer.duration;
      src.connect(gain);
      src.start(0);

      this.gain = gain;
      this.source = src;
      this.sourceKind = this.requestedSource;
    } catch {
      this.failed = true;
      this.source = null;
      this.sourceKind = null;
    }
  }
}
```

- [ ] **Step 2: Wire the source selection into `Synth`**

In `src/audio/Synth.ts`, change the import:

```diff
-import { TrackPlayer } from './TrackPlayer';
+import { TrackPlayer, type TrackSource } from './TrackPlayer';
```

Add the field next to the existing `track`:

```diff
   private readonly track = new TrackPlayer(() => this.onTrackFailed());
+  /** Which recording the track should play: 'full' for the action, 'loop' for
+   *  the menus. */
+  private trackSource: TrackSource = 'full';
```

Replace the whole `setBgmMode` body:

```ts
  setBgmMode(mode: BgmMode): void {
    this.mode = mode;
    this.jingleBar = 0;
    this.step = 0;
    const ctx = this.ctx;
    const bus = this.bgmBus;
    if (!ctx || !bus || this.disposed) return;

    // 'full' is the six-minute recording for the action; 'loop' is the first
    // 24 seconds for the menus. A track that failed to decode never gets
    // another chance — the synth patterns cover for it instead.
    this.trackSource = mode === 'gameplay' || mode === 'boss' ? 'full' : 'loop';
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
```

Inside `switchBgmSource`, replace the `this.track.play(ctx, bus);` call with:

```ts
      this.track.play(ctx, bus, this.trackSource);
```

In `startBgm`, replace the `this.track.play(ctx, bus);` call with:

```ts
      this.track.play(ctx, bus, this.trackSource);
```

Replace the `bgmPlaying` getter:

```ts
  /** True while the BGM transport is running. */
  get bgmPlaying(): boolean {
    if (this.disposed) return false;
    // The recorded track counts as playing even though the synth scheduler is
    // idle behind it.
    return this.trackActive ? this.track.playing : this.running;
  }
```

- [ ] **Step 3: Typecheck and build**

```bash
cd F:\AI\MM\void-hunter-3d
npx tsc --noEmit
npx vite build
```

Expected: 0 errors.

- [ ] **Step 4: Manual audio check with the probe**

Start a preview server:

```bash
cd F:\AI\MM\void-hunter-3d
npx vite preview --port 4173
```

Wait for it to bind. Then, in a second shell:

```bash
cd F:\AI\MM\void-hunter-3d
node -e "
const { launchChromium } = await import('./tools/browser.mjs');
const b = await launchChromium({ headless: true, args: ['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-sandbox','--autoplay-policy=no-user-gesture-required'] });
const p = await b.newPage({ viewport: { width: 1280, height: 900 } });
await p.goto('http://localhost:4173/?capture=1', { waitUntil: 'load', timeout: 120000 });
await p.waitForSelector('canvas');
await p.mouse.click(640, 450);
await p.waitForTimeout(2500);
console.log('title  ', JSON.stringify(await p.evaluate(() => window.voidHunter.debug.audio())));
await p.keyboard.press('Enter');
await p.waitForTimeout(3500);
console.log('game   ', JSON.stringify(await p.evaluate(() => window.voidHunter.debug.audio())));
await p.evaluate(() => window.voidHunter.debug.forceBoss(0));
await p.waitForTimeout(1500);
console.log('boss   ', JSON.stringify(await p.evaluate(() => window.voidHunter.debug.audio())));
await b.close();
" --input-type=module
```

Expected:
- `title` → `track.ready: true`, `track.active: true`, `track.playing: true`, `track.currentSource: "loop"`.
- `game` → `track.currentSource: "full"`.
- `boss` → `track.currentSource: "full"`.

If `currentSource` is not in the probe output, add it to `Synth.trackState` (the `trackState` getter returns `{ ready, playing, decoding, broken, active }` — add `source: this.track.currentSource`).

- [ ] **Step 5: Record progress**

```bash
echo "task 1 ost 24s loop + fades + source selection complete, $(date -Iseconds)" >> F:\AI\MM\void-hunter-3d\docs\superpowers\progress.log
```

---

### Task 2: Volúmenes — SFX −15%, laser −35%

**Files:**
- Modify: `src/audio/Synth.ts:47` (`SFX_BUS_GAIN`) and the laser voice.

**Interfaces:**
- Consumes: nothing from Task 1.
- Produces:
  - `export const SFX_BUS_GAIN = 0.85` (module-local const)
  - `export const LASER_GAIN_SCALE = 0.8` (module-local const)
  - `Synth.get sfxBusGain(): number` — exposes the live bus gain for the harness.

- [ ] **Step 1: Change the bus gain and add the laser scale**

In `src/audio/Synth.ts`, replace:

```ts
const SFX_BUS_GAIN = 1;
```

with:

```ts
/**
 * Everything on the sfx bus — explosions, shots, hits, UI — sits 15% quieter
 * than it used to, so the recorded OST is not fighting the effects.
 */
const SFX_BUS_GAIN = 0.85;

/**
 * The laser voice gets an EXTRA 20% on top of the bus reduction. The laser
 * already travels through `sfxBus`, so the total is
 * `SFX_BUS_GAIN * LASER_GAIN_SCALE` = 0.85 * 0.8 = 0.68, i.e. 35% quieter
 * than the original laser while every other effect is only 15% quieter.
 */
const LASER_GAIN_SCALE = 0.8;
```

- [ ] **Step 2: Apply the scale to the sustained laser voice**

In `startLaser`, replace:

```ts
    vgain.gain.linearRampToValueAtTime(0.22 * gain, now + LASER_FADE_IN_S);
```

with:

```ts
    vgain.gain.linearRampToValueAtTime(
      0.22 * gain * LASER_GAIN_SCALE,
      now + LASER_FADE_IN_S,
    );
```

- [ ] **Step 3: Apply the scale to the per-tick zap**

In `laserTick`, replace:

```ts
      square(rc, 1400 * clamp(pitch, 0.25, 4), 0.028, 0.1 * clamp(gain, 0, 4), {
```

with:

```ts
      square(
        rc,
        1400 * clamp(pitch, 0.25, 4),
        0.028,
        0.1 * clamp(gain, 0, 4) * LASER_GAIN_SCALE,
        {
```

and close that call with `});` → `        },\n      );` so the trailing object literal still ends correctly. The full call becomes:

```ts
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
```

- [ ] **Step 4: Expose the gains for the harness**

Add to `Synth`, next to `bgmPlaying`:

```ts
  /** The live SFX bus gain, for the capture harness. */
  get sfxBusGain(): number {
    return this.sfxBus?.gain.value ?? SFX_BUS_GAIN;
  }

  /** The laser-only extra attenuation, for the capture harness. */
  get laserGainScale(): number {
    return LASER_GAIN_SCALE;
  }
```

- [ ] **Step 5: Typecheck and build**

```bash
cd F:\AI\MM\void-hunter-3d
npx tsc --noEmit
npx vite build
```

Expected: 0 errors.

- [ ] **Step 6: Record progress**

```bash
echo "task 2 audio mix (sfx -15%, laser -35%) complete, $(date -Iseconds)" >> F:\AI\MM\void-hunter-3d\docs\superpowers\progress.log
```

---

### Task 3: Aim instantáneo

**Files:**
- Modify: `src/sim/World.ts` (the aim block, ~line 706) and its import line.
- Modify: `src/core/settings.ts` (remove `PLAYER_AIM_LERP_PER_S`).
- Modify: `src/core/Game.ts` (one line in `tick`, plus the `pointerToWorld` comment).

**Interfaces:**
- Consumes: `hooks.input.aimPoint` (unchanged).
- Produces: the ship's nose points at the pointer with no interpolation. `PLAYER_AIM_LERP_PER_S` is removed from `core/settings.ts`.

- [ ] **Step 1: Make the aim snap instead of lerp**

In `src/sim/World.ts`, replace:

```ts
      if (Math.hypot(dx, dy) > PLAYER_AIM_DEADZONE) {
        const targetAimDeg = THREE.MathUtils.radToDeg(Math.atan2(-dx, dy));
        // Shortest-path delta: the aim can legitimately swing the full 180°
        // when the cursor crosses the ship, and interpolating the raw numbers
        // would send it the long way round through the tail.
        p.aimDeg += angleDelta(p.aimDeg, targetAimDeg) * Math.min(1, PLAYER_AIM_LERP_PER_S * dt);
      }
```

with:

```ts
      if (Math.hypot(dx, dy) > PLAYER_AIM_DEADZONE) {
        // Snap. No interpolation: the nose points at the pointer the instant
        // the pointer moves. The deadzone above is what keeps that stable —
        // without it, a cursor sitting on the hull would spin the ship.
        p.aimDeg = THREE.MathUtils.radToDeg(Math.atan2(-dx, dy));
      }
```

- [ ] **Step 2: Drop the now-unused import and constant**

In `src/sim/World.ts`, replace:

```ts
import { angleDelta, wrapDeg } from './paths';
```

with:

```ts
import { wrapDeg } from './paths';
```

(`angleDelta` is no longer used; `noUnusedLocals` would fail the typecheck otherwise.)

In `src/core/settings.ts`, delete the whole `PLAYER_AIM_LERP_PER_S` block:

```ts
/**
 * Aim smoothing: how fast the nose swings onto the pointer, as an exponential
 * rate per second (the nose is an ANGLE, so `angleDelta` does the wrapping and
 * this only sets how eager it is). 12 gives a ~0.08 s time constant: fast
 * enough that a 90° flick reads as instant, slow enough that the ship is
 * visibly *steered* rather than teleported onto the cursor.
 */
export const PLAYER_AIM_LERP_PER_S = 12;
```

- [ ] **Step 3: Make the pointer projection use the current camera**

The pointer is projected onto the play plane through the camera, and the camera's
`matrixWorld` is only recomposed by the renderer at draw time. Without this
line, the aim chases a pointer position computed from the previous frame's
camera — with the smoothing gone, that shows up as visible jitter.

In `src/core/Game.ts`, at the top of `tick`, right after `const p = this.world.player;`, add:

```ts
    // The pointer is projected onto the play plane THROUGH the camera, so the
    // camera's world matrix has to be current before the aim is read. Without
    // this the aim chases a pointer position that is one frame stale, and with
    // the aim smoothing removed that reads as jitter.
    this.rig.camera.updateMatrixWorld();
```

- [ ] **Step 4: Typecheck and build**

```bash
cd F:\AI\MM\void-hunter-3d
npx tsc --noEmit
npx vite build
```

Expected: 0 errors. (`noUnusedLocals` will catch a leftover `PLAYER_AIM_LERP_PER_S` import if one was missed.)

- [ ] **Step 5: Aim-check**

```bash
cd F:\AI\MM\void-hunter-3d
node tools/aim-check.mjs "http://localhost:4173/?capture=1" aimcheck-aim
```

Expected: the `nose tracks the pointer` row still passes. The `shots leave along the nose` row may also still pass — it is replaced in Task 7.

- [ ] **Step 6: Record progress**

```bash
echo "task 3 instant aim complete, $(date -Iseconds)" >> F:\AI\MM\void-hunter-3d\docs\superpowers\progress.log
```

---

### Task 4: Disparos con rumbo fijo

**Files:**
- Modify: `src/sim/World.ts` (the `updateBullets` homing block).

**Interfaces:**
- Consumes: nothing from Task 3.
- Produces: player bullets never change direction after spawn.

- [ ] **Step 1: Remove the homing pass**

In `src/sim/World.ts`, inside `updateBullets`, delete the whole block:

```ts
      // Player bullets home on the cursor: every tick the velocity is rewritten
      // so its tip tracks the current aim direction. Without this, a fast
      // cursor can leave bullets flying at a stale direction, which reads as
      // "firing from the side" (the player is aiming at a target the bullet
      // no longer points at). Speed is preserved — only the heading updates.
      if (b.friendly) {
        const sp = Math.hypot(b.vx, b.vy);
        if (sp > 0) {
          b.vx = this.player.aimX * sp;
          b.vy = this.player.aimY * sp;
        }
      }
```

The bullet's velocity is now written exactly once, at spawn, in `firePlasma`:
`b.vx = p.aimX * PLAYER_BULLET_SPEED`. It is never touched again.

- [ ] **Step 2: Typecheck and build**

```bash
cd F:\AI\MM\void-hunter-3d
npx tsc --noEmit
npx vite build
```

Expected: 0 errors.

- [ ] **Step 3: Record progress**

```bash
echo "task 4 fixed bullet heading complete, $(date -Iseconds)" >> F:\AI\MM\void-hunter-3d\docs\superpowers\progress.log
```

---

### Task 5: Cursor del SO oculto

**Files:**
- Modify: `src/core/Input.ts` (add a `pointerleave` listener).
- Modify: `src/core/Game.ts` (toggle the body class).
- Modify: `src/ui/hud.css` (the toggle buttons keep a visible cursor).

**Interfaces:**
- Consumes: `Input.pointer.active` (now cleared on `pointerleave`).
- Produces: `document.body` carries the class `vh-cursor-hidden` while the pointer is inside the page.

- [ ] **Step 1: Clear `pointer.active` when the pointer leaves**

In `src/core/Input.ts`, find the listener registration block (the `window.addEventListener` calls) and add, next to them:

```ts
    // Leaving the window ends pointer control: the ship stops chasing a cursor
    // that is not there, and the crosshair disappears with it.
    const onPointerLeave = () => {
      this.pointer.active = false;
    };
    document.addEventListener('pointerleave', onPointerLeave);
```

- [ ] **Step 2: Hide the OS cursor via a body class**

In `src/core/Game.ts`, add a field near the other private flags:

```ts
  /** True while the OS cursor is hidden and the spatial crosshair is shown. */
  private cursorHidden = false;
```

Add a method to `Game`:

```ts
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
```

Call it from `render(dt)`, at the top:

```ts
  private render(dt: number): void {
    const t = this.clockT;
    this.syncCursorVisibility();
```

- [ ] **Step 3: Add the CSS**

In `src/ui/hud.css`, append:

```css
/*
 * The OS cursor is hidden while the pointer is over the game; a spatial
 * crosshair marks the aim point instead (see src/render/Crosshair.ts).
 * The HUD's own buttons keep a visible cursor — a control you cannot
 * identify is a control you will not press.
 */
body.vh-cursor-hidden,
body.vh-cursor-hidden .vh-canvas {
  cursor: none;
}

body.vh-cursor-hidden .vh-hud__toggle {
  cursor: pointer;
}
```

- [ ] **Step 4: Typecheck and build**

```bash
cd F:\AI\MM\void-hunter-3d
npx tsc --noEmit
npx vite build
```

Expected: 0 errors.

- [ ] **Step 5: Record progress**

```bash
echo "task 5 hidden os cursor complete, $(date -Iseconds)" >> F:\AI\MM\void-hunter-3d\docs\superpowers\progress.log
```

---

### Task 6: Mira roja 3D

**Files:**
- Create: `src/render/Crosshair.ts`.
- Modify: `src/render/FieldRenderer.ts` (own the crosshair, expose it).
- Modify: `src/core/Game.ts` (feed it every frame).

**Interfaces:**
- Consumes: `Input.pointerToWorld(camera, out)` for the pointer's world position.
- Produces:
  - `export class Crosshair` with `readonly object: THREE.Sprite`, `setVisible(v: boolean): void`, `setPosition(x, y, z): void`.
  - `FieldRenderer.crosshair: Crosshair` (public readonly) and `FieldRenderer.setCrosshair(x, y, visible): void`.

- [ ] **Step 1: Create `src/render/Crosshair.ts`**

```ts
/**
 * VOID HUNTER 3D — the spatial crosshair.
 *
 * A red reticle drawn IN the world at the pointer's position on the play
 * plane. It is a `THREE.Sprite`, so it always faces the camera without any
 * rotation code, and its texture is painted procedurally into a canvas at
 * boot — the project ships no image assets.
 *
 * `depthTest: false` keeps it on top of everything: a reticle you cannot see
 * behind a ship is worse than useless, and this is an aiming aid, not a piece
 * of scenery.
 */
import * as THREE from 'three';

/** Texture size in px. */
const TEX_SIZE = 128;

/** World-space size of the reticle. */
const SIZE = 1.2;

/**
 * Paint the reticle: four arms with a gap in the middle plus a centre dot, in
 * red. Drawn on a transparent canvas so the sprite's alpha is the mask.
 */
function buildReticleTexture(): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = TEX_SIZE;
  cv.height = TEX_SIZE;
  const g = cv.getContext('2d');
  if (!g) return new THREE.CanvasTexture(cv);

  const c = TEX_SIZE / 2;
  g.clearRect(0, 0, TEX_SIZE, TEX_SIZE);
  g.strokeStyle = '#ff3b3b';
  g.fillStyle = '#ff3b3b';
  g.lineWidth = 7;
  g.lineCap = 'round';

  // Four arms, with a gap so the reticle reads as a sight rather than a blob.
  const gap = 18;
  const reach = 50;
  const arms: [number, number][] = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];
  for (const [dx, dy] of arms) {
    g.beginPath();
    g.moveTo(c + dx * gap, c + dy * gap);
    g.lineTo(c + dx * reach, c + dy * reach);
    g.stroke();
  }

  // Centre dot.
  g.beginPath();
  g.arc(c, c, 5, 0, Math.PI * 2);
  g.fill();

  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  return tex;
}

export class Crosshair {
  readonly object: THREE.Sprite;

  constructor() {
    this.object = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: buildReticleTexture(),
        transparent: true,
        depthTest: false,
        depthWrite: false,
        // The reticle is UI, not lit scenery: it must not be dimmed by the
        // scene's lighting or the post-FX grade.
        toneMapped: false,
      }),
    );
    this.object.name = 'crosshair';
    this.object.scale.set(SIZE, SIZE, 1);
    this.object.renderOrder = 30;
    this.object.visible = false;
  }

  setVisible(v: boolean): void {
    this.object.visible = v;
  }

  setPosition(x: number, y: number, z: number): void {
    this.object.position.set(x, y, z);
  }
}
```

- [ ] **Step 2: Own it in `FieldRenderer`**

In `src/render/FieldRenderer.ts`, add the import:

```ts
import { Crosshair } from './Crosshair';
```

Inside the `FieldRenderer` class, add the field and wire it into the scene. Find the constructor's tail (where `this.laser` is added) and add after it:

```ts
    // ---- Crosshair.
    this.crosshair = new Crosshair();
    this.group.add(this.crosshair.object);
```

and declare the field next to the other private fields:

```ts
  /** The spatial crosshair that replaces the OS cursor. */
  readonly crosshair: Crosshair;
```

Add the setter:

```ts
  /** Move the crosshair to the pointer's world position, or hide it. */
  setCrosshair(x: number, y: number, visible: boolean): void {
    this.crosshair.setVisible(visible);
    if (visible) this.crosshair.setPosition(x, y, Z.player + 0.4);
  }
```

- [ ] **Step 3: Feed it every frame from `Game`**

In `src/core/Game.ts`, add a scratch vector next to `_aim`:

```ts
  /** Pointer projected onto the play plane, for the crosshair. */
  private _cross = new THREE.Vector3();
```

In `render(dt)`, right after `this.syncCursorVisibility();` add:

```ts
    // The crosshair follows the pointer in EVERY phase, including the menus:
    // it is a pointer indicator, not a gameplay element. That is why it is
    // projected here instead of reusing the phase-gated aimPoint.
    if (this.input.pointer.active) {
      this.input.pointerToWorld(this.rig.camera, this._cross);
      this.field.setCrosshair(this._cross.x, this._cross.y, true);
    } else {
      this.field.setCrosshair(0, 0, false);
    }
```

- [ ] **Step 4: Typecheck and build**

```bash
cd F:\AI\MM\void-hunter-3d
npx tsc --noEmit
npx vite build
```

Expected: 0 errors.

- [ ] **Step 5: Aim-check + visual**

```bash
cd F:\AI\MM\void-hunter-3d
node tools/aim-check.mjs "http://localhost:4173/?capture=1" aimcheck-crosshair
```

Open `aimcheck-crosshair/04-ship-on-cursor.png`. Confirm: the OS cursor is gone and a small red reticle sits at the pointer's position, aligned with the ship's nose.

- [ ] **Step 6: Record progress**

```bash
echo "task 6 spatial crosshair complete, $(date -Iseconds)" >> F:\AI\MM\void-hunter-3d\docs\superpowers\progress.log
```

---

### Task 7: Checks del harness + probes

**Files:**
- Modify: `src/core/Game.ts` (extend the `debug.audio()` probe, add `debug.crosshair()`).
- Modify: `tools/aim-check.mjs` (replace one check, add three).

**Interfaces:**
- Consumes: `FieldRenderer.crosshair` (Task 6), `Synth.sfxBusGain` / `Synth.laserGainScale` (Task 2), `TrackPlayer.currentSource` (Task 1).
- Produces:
  - `Game.debug.audio()` gains `sfxBusGain: number`, `laserGainScale: number`, `track.source: TrackSource | null`.
  - `Game.debug.crosshair(): { x: number; y: number; visible: boolean }` — canvas-relative pixels.

- [ ] **Step 1: Extend the audio probe**

In `src/core/Game.ts`, replace the `audio:` debug entry with:

```ts
      audio: () => ({
        ctx: synth.ready ? 'running' : 'none',
        mode: synth.bgmMode,
        track: synth.trackState,
        muted: synth.muted,
        volume: synth.masterVolume,
        sfxBusGain: synth.sfxBusGain,
        laserGainScale: synth.laserGainScale,
      }),
```

And in `src/audio/Synth.ts`, add `source` to the `trackState` getter:

```ts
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
```

- [ ] **Step 2: Add the crosshair probe**

In `src/core/Game.ts`, next to the `audio:` entry, add:

```ts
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
```

(`this._v2` is an existing scratch vector in `Game`.)

- [ ] **Step 3: Replace the shots check in `tools/aim-check.mjs`**

In `tools/aim-check.mjs`, find the existing block that pushes `shotErrs` and the `check('shots leave along the nose', ...)` call, and replace BOTH with the two new checks. The new code needs the cursor to be still for the "matches aim at rest" comparison, so it runs as its own phase after the sweep:

```js
  // ---- Shots keep their heading, and match the aim when the cursor is still.
  //
  // The old "shots leave along the nose" check compared a fired shot's heading
  // against the CURRENT aim. That is wrong for the new behaviour: a shot is
  // frozen at the direction it was fired in, so a moving cursor makes the two
  // disagree by design. Two checks replace it: the heading must never change
  // while the shot is in flight, and with a still cursor it must equal the aim.
  await page.mouse.move(cx, cy + box.height * 0.2, { steps: 10 });
  await sleep(600);
  await page.mouse.down();
  await sleep(400);
  const shotA = await page.evaluate(() => window.voidHunter?.debug?.aim?.() ?? null);
  await sleep(400);
  const shotB = await page.evaluate(() => window.voidHunter?.debug?.aim?.() ?? null);
  await page.mouse.up();

  const headingDrift =
    shotA.shotDeg !== null && shotB.shotDeg !== null
      ? Math.abs(angDiff(shotA.shotDeg, shotB.shotDeg))
      : Infinity;
  check(
    'shot heading never changes',
    headingDrift < 0.5,
    `drift ${headingDrift === Infinity ? 'n/a' : headingDrift.toFixed(3) + '°'} over 0.4 s ` +
      `(fired ${shotA.shotDeg === null ? 'n/a' : shotA.shotDeg.toFixed(1) + '°'})`,
  );

  const restErr =
    shotB.shotDeg !== null ? Math.abs(angDiff(shotB.shotDeg, shotB.aimDeg)) : Infinity;
  check(
    'shot heading matches aim at rest',
    restErr < 1,
    `error ${restErr === Infinity ? 'n/a' : restErr.toFixed(3) + '°'} with a still cursor`,
  );
```

And delete the old `shotErrs` push and the old `check('shots leave along the nose', ...)` call (plus the `worstShot` variable and the `shotErrs` declaration if nothing else uses it).

- [ ] **Step 4: Add the crosshair and audio-mix checks**

In `tools/aim-check.mjs`, after the crosshair is enabled (Task 6), add:

```js
  // ---- The crosshair sits on the mouse, in canvas pixels.
  const mouseX = box.width * 0.62;
  const mouseY = box.height * 0.34;
  await page.mouse.move(box.x + mouseX, box.y + mouseY, { steps: 12 });
  await sleep(500);
  const ch = await page.evaluate(() => window.voidHunter?.debug?.crosshair?.() ?? null);
  const chErr = ch ? Math.hypot(ch.x - mouseX, ch.y - mouseY) : Infinity;
  check(
    'crosshair tracks the mouse',
    !!ch && ch.visible && chErr < 2,
    ch
      ? `offset ${chErr.toFixed(2)} px, visible=${ch.visible}`
      : 'no crosshair probe',
  );

  // ---- The mix: SFX bus at 0.85, laser scaled a further 0.8.
  const mix = await page.evaluate(() => window.voidHunter?.debug?.audio?.() ?? null);
  const effective = mix ? mix.sfxBusGain * mix.laserGainScale : NaN;
  check(
    'audio mix gains',
    !!mix && Math.abs(mix.sfxBusGain - 0.85) < 1e-6 &&
      Math.abs(mix.laserGainScale - 0.8) < 1e-6 &&
      Math.abs(effective - 0.68) < 1e-6,
    mix
      ? `sfx=${mix.sfxBusGain} laser=${mix.laserGainScale} effective=${effective.toFixed(4)}`
      : 'no audio probe',
  );
```

- [ ] **Step 5: Run the full harness**

```bash
cd F:\AI\MM\void-hunter-3d
node tools/aim-check.mjs "http://localhost:4173/?capture=1" aimcheck-new
```

Expected: **12/12 checks passed** (was 9: one replaced by two, three added).

- [ ] **Step 6: Record progress**

```bash
echo "task 7 harness checks (9 -> 12) complete, $(date -Iseconds)" >> F:\AI\MM\void-hunter-3d\docs\superpowers\progress.log
```

---

### Task 8: Verificación final, README y HTML standalone

**Files:**
- Modify: `README.md`.
- Regenerate: `dist/`, `void-hunter-3d.html`.

**Interfaces:**
- Consumes: everything from Tasks 1–7.
- Produces: the shipped artifact.

- [ ] **Step 1: Full verification on the standalone HTML**

```bash
cd F:\AI\MM\void-hunter-3d
npx tsc --noEmit
npx vite build
npm run single
npm run verify
node tools/aim-check.mjs "file:///F:/AI/MM/void-hunter-3d/void-hunter-3d.html" aimcheck-single
```

Expected: `npm run verify` reports `0 external references` and `OK — autocontenido`; the aim-check reports 12/12 against the `file://` URL.

- [ ] **Step 2: Full playtest**

```bash
cd F:\AI\MM\void-hunter-3d
npx vite preview --port 4173
node tools/playtest.mjs http://localhost:4173/?capture=1 playtest-final
```

Expected: `errors: 0`, `warnings: 0`.

- [ ] **Step 3: Visual capture of the new state**

Take one capture with the crosshair visible over the ship, at 4x, so the reticle and the nose alignment can be checked:

```js
// tools/tmp-final-crosshair.mjs
import { launchChromium } from './browser.mjs';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await launchChromium({
  headless: true,
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox', '--mute-audio'],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
await page.goto('file:///F:/AI/MM/void-hunter-3d/void-hunter-3d.html?capture=1', { waitUntil: 'load', timeout: 120000 });
await page.waitForSelector('canvas');
await page.keyboard.press('Enter');
await sleep(4000);
const box = await page.locator('canvas').boundingBox();
await page.mouse.move(box.x + box.width * 0.18, box.y + box.height * 0.38, { steps: 10 });
await sleep(1800);
await page.mouse.down();
await sleep(900);
await page.screenshot({ path: 'final-out/crosshair-and-lasers.png' });
await page.mouse.up();
await browser.close();
```

Look at the capture: the red reticle must sit at the pointer, aligned with the ship's nose, and the laser streaks must leave the cannons without curving.

- [ ] **Step 4: Update the README**

In `README.md`:

1. In the controls table, the mouse row must say the nose and the shots follow the pointer, and note the red crosshair:

```md
| Mover nave | Mouse (o `WASD` / flechas) |
| **Apuntar** | El mouse — la punta de la nave sigue al cursor, sin latencia |
```

2. In the "Puntería" section, replace the paragraph about the smoothing with the new behaviour:

```md
La puntería es un **ángulo**, no un offset: `aimDeg` es la rotación Z que lleva
el morro (los cascos se autoran con la nariz en +Y) hasta el cursor, y `aimX`/
`aimY` son ese mismo vector unitario. El aim **no se suaviza**: el morro
apunta exactamente al cursor. Lo único que lo estabiliza es el deadzone de
0.875 u — sin él, un cursor posado sobre el casco haría girar la nave.

Los **disparos no cambian nunca de rumbo**: la velocidad se escribe una sola
vez, al dispararse, y no se vuelve a tocar. Un disparo en vuelo sigue
apuntando al mouse del momento del disparo, no al mouse de ahora.

El cursor del sistema operativo se oculta mientras el puntero está sobre la
página, y en su lugar aparece una **retícula roja 3D** (`src/render/
Crosshair.ts`) en la posición world del puntero — un sprite con textura
generada por código, sin assets.
```

3. In the "Notas de implementación" section, add:

```md
**Por qué el loop de menú son 24 s.** Los OST de título / victoria /
game-over son un loop de los primeros 24 segundos de la misma canción, sobre
un **segundo AudioBuffer** construido a partir del primero (un solo decode).
Los dos buffers llevan un **fade de 30 ms** en sus bordes: un corte
arbitrario de 24 s de un tema de seis minutos no es continuo en fase, y sin
el fade el loop hace *click* en la costura. `TrackPlayer` sólo reinicia el
source cuando cambia el buffer pedido, así que entrar al boss no corta la
música.
```

4. In the audio section of the README's implementation notes, add:

```md
**Por qué el bus de SFX bajó y el laser bajó más.** El laser ya pasa por
`sfxBus`, así que bajar el bus a 0.85 lo baja a él también. El −20% extra va
en su propia voz (`LASER_GAIN_SCALE`), y el total del laser queda en
0.85 × 0.80 = 0.68: 35% más bajo, mientras el resto de los efectos baja
15%.
```

- [ ] **Step 5: Record progress and deliver**

```bash
echo "task 8 final verification + readme complete (HTML $(stat -c '%s' F:\AI\MM\void-hunter-3d\void-hunter-3d.html) bytes), $(date -Iseconds)" >> F:\AI\MM\void-hunter-3d\docs\superpowers\progress.log
```

Then deliver to the user: the rebuilt `void-hunter-3d.html`, the capture from
Step 3, and a summary of the four changes with the verification numbers.
