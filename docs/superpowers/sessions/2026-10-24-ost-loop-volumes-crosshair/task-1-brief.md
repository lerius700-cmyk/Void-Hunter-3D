# Task 1 — Loop de 24 s con fades + selección por modo

**Contexto:** `brief-00-common.md` (leelo primero). Esta task reemplaza el OST de
tienda/menú: título, victoria y game-over pasan a sonar un **loop de 24 s** de la misma
canción (en vez de los patrones sintetizados). Gameplay y boss siguen con la grabación
completa de 6:02.

**Scope:** `src/audio/TrackPlayer.ts` (reescritura completa) y `src/audio/Synth.ts`.
**Fuera de scope:** cualquier otro archivo. Si tocás `Synth.ts` para otra cosa, va fuera.

---

## Interfaces que producís

```ts
export type TrackSource = 'full' | 'loop';            // en src/audio/TrackPlayer.ts
TrackPlayer.play(ctx: AudioContext, dest: AudioNode, source: TrackSource): void
TrackPlayer.get currentSource(): TrackSource | null
TrackPlayer.get ready(): boolean          // true sólo cuando AMBOS buffers existen
Synth.get bgmPlaying(): boolean
Synth.get trackState(): { ready, playing, decoding, broken, active, source }
```

---

## Step 1 — Reescribí `src/audio/TrackPlayer.ts` completo

Sustituí el archivo entero por este contenido (LF al final de línea):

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

---

## Step 2 — `src/audio/Synth.ts`: que los menús usen el loop

### 2a. Import

```diff
-import { TrackPlayer } from './TrackPlayer';
+import { TrackPlayer, type TrackSource } from './TrackPlayer';
```

### 2b. Campo nuevo

Junto al campo `track` existente (línea ~300):

```diff
   private readonly track = new TrackPlayer(() => this.onTrackFailed());
+  /** Which recording the track should play: 'full' for the action, 'loop' for
+   *  the menus. */
+  private trackSource: TrackSource = 'full';
```

### 2c. `setBgmMode` — cuerpo COMPLETO (reemplazalo entero)

> **Ojo con el orden de las dos líneas de arriba.** El source se elige ANTES del guard
> `if (!ctx || !bus …) return`. Razón: `Game` llama `setBgmMode('title')` desde su
> constructor, **antes** de que exista el `AudioContext`. Si la asignación del source
> quedara detrás del guard, el título del arranque nunca elegiría 'loop' y sonaría el
> patrón sintetizado — que es justo lo que esta task viene a cambiar.

```ts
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
```

### 2d. `startBgm` — cuerpo COMPLETO (reemplazalo entero)

> Antes, `startBgm()` arrancaba el **scheduler del synth** salvo que la pista ya
> estuviera activa. Con los menús usando la pista, el título del arranque tiene que
> arrancar la PISTA. Por eso la rama de la pista va primero y es la que decide; el
> synth queda como fallback para un navegador que no puede decodificar el Opus.

```ts
  /** Start (or resume) the looping BGM. Repeated calls do not stack transport. */
  startBgm(): void {
    const ctx = this.ctx;
    const bus = this.bgmBus;
    if (!ctx || !bus || this.disposed) return;

    // The recorded track is the BGM whenever it decoded: the menus play the
    // 24 s loop, the action plays the full recording. The synth patterns are
    // only the fallback for a browser that cannot decode the track.
    if (!this.track.broken) {
      if (!this.trackActive) this.switchBgmSource(true);
      // Idempotent for the SAME source: an unpause must not rewind the music.
      this.track.play(ctx, bus, this.trackSource);
      const now = ctx.currentTime;
      bus.gain.cancelScheduledValues(now);
      bus.gain.setValueAtTime(bus.gain.value, now);
      bus.gain.linearRampToValueAtTime(BGM_BUS_GAIN, now + 0.15);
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
      bus.gain.linearRampToValueAtTime(BGM_BUS_GAIN, now + 0.15);
    }
    this.startScheduler();
  }
```

### 2e. `switchBgmSource` — la llamada a `track.play` lleva el source

Dentro de `switchBgmSource`, en la rama `useTrack`:

```diff
-      this.track.play(ctx, bus);
+      this.track.play(ctx, bus, this.trackSource);
```

### 2f. `bgmPlaying` — getter COMPLETO

```ts
  /** True while the BGM transport is running. */
  get bgmPlaying(): boolean {
    if (this.disposed) return false;
    // The recorded track counts as playing even though the synth scheduler is
    // idle behind it.
    return this.trackActive ? this.track.playing : this.running;
  }
```

### 2g. `trackState` — agregar `source`

```ts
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
```

---

## Step 3 — Typecheck y build

```powershell
Set-Location 'F:\AI\MM\void-hunter-3d'
npx tsc --noEmit
npx vite build
```

Esperado: 0 errores, sin output en tsc.

---

## Step 4 — Verificación con el probe (OBLIGATORIA)

1. Comprobá el puerto 4173; si está ocupado usá 4174.
2. Arrancá `npx vite preview --port <PUERTO>` en background.
3. Esperá a que bindee y corré este script (adaptá el puerto):

```powershell
Set-Location 'F:\AI\MM\void-hunter-3d'
@'
import { launchChromium } from './tools/browser.mjs';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await launchChromium({
  headless: true,
  args: ['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-gpu-sandbox','--no-sandbox','--mute-audio','--autoplay-policy=no-user-gesture-required'],
});
const p = await b.newPage({ viewport: { width: 1280, height: 900 } });
const errs = [];
p.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
await p.goto('http://localhost:PUERTO/?capture=1', { waitUntil: 'load', timeout: 120000 });
await p.waitForSelector('canvas');
await p.mouse.click(640, 450);
await sleep(3000);
console.log('title ', JSON.stringify(await p.evaluate(() => window.voidHunter.debug.audio())));
await p.keyboard.press('Enter');
await sleep(3500);
console.log('game  ', JSON.stringify(await p.evaluate(() => window.voidHunter.debug.audio())));
await p.evaluate(() => window.voidHunter.debug.forceBoss(0));
await sleep(1500);
console.log('boss  ', JSON.stringify(await p.evaluate(() => window.voidHunter.debug.audio())));
console.log('errors', JSON.stringify(errs));
await b.close();
'@ | Set-Content -Encoding UTF8 -Path '.\tools\tmp-audio-loop.mjs'
node .\tools\tmp-audio-loop.mjs
```

> `node` con un `.mjs` usa ESM ✓. Si el shell se queja del `@' … '@`, escribí el
> archivo con la tool `write` en vez de here-string.

**Criterios de aceptación (los tres tienen que cumplirse):**

| Momento | `track.source` esperado | `track.ready` | `track.playing` | `track.broken` |
|---|---|---|---|---|
| `title` | `"loop"` | `true` | `true` | `false` |
| `game` | `"full"` | `true` | `true` | `false` |
| `boss` | `"full"` | `true` | `true` | `false` |

- `errors` debe ser `[]`.
- Si `title` no da `"loop"`: el source no se eligió en el arranque. Revisá que la
  asignación de `trackSource` esté ANTES del guard de `ctx` en `setBgmMode`, y que
  `startBgm()` tenga la rama de la pista antes de la del synth.
- Si `track.playing` es `false` en `title`: el decode no terminó o `wanted` no llegó a
  activarse. Revisá la rama de `startBgm()`.

**No borres el script al final** — movélo a `.superpowers/trash/` con prefijo `_trash_`
(el borrado está bloqueado).

---

## Step 5 — Registrar el progreso

```powershell
Add-Content -Encoding UTF8 -Path 'F:\AI\MM\void-hunter-3d\docs\superpowers\progress.log' -Value "task 1 ost 24s loop + fades + source selection complete, $(Get-Date -Format s)"
```

---

## Reporte

Escribí el reporte completo en
`F:\AI\MM\void-hunter-3d\.superpowers\sdd\2026-10-24-ost-loop-volumes-crosshair\task-1-report.md`
con la estructura del brief-00. En el chat devolvé sólo: status, resumen de una línea de
los tests, y concerns.

**Criterio de "done":** tsc limpio, vite build limpio, y los TRES momentos del probe
con el `source` esperado.
