# Task 1

The three volume levels in `Synth`

**Files:**
- Modify: `src/audio/Synth.ts` (constants, state, getters/setters, the 4 bgm ramp targets, `buildGraph`, the `sfxBusGain` getter)
- Modify: `src/core/Game.ts` (the `debug.audio()` probe only — expose the three volumes)

**Interfaces:**
- Consumes: nothing new (the `Synth` already owns the audio graph).
- Produces:
  ```ts
  get musicVolume(): number;      // 0..1
  get sfxVolume(): number;         // 0..1
  get masterVolume(): number;     // 0..1 (already existed)
  setMusicVolume(v: number): void;
  setSfxVolume(v: number): void;
  setVolume(v: number): void;     // already existed (master)
  ```
  And the probe `window.voidHunter.debug.audio()` gains `musicVolume`, `sfxVolume` and `masterVolume`.

- [ ] **Step 1: Replace the three constants with named defaults**

In `src/audio/Synth.ts`, the current block is:

```ts
const DEFAULT_VOLUME = 0.8;
const SFX_BUS_GAIN = 0.85;
```

…plus, further down, `const BGM_BUS_GAIN = 0.9;` and `const LASER_GAIN_SCALE = 0.65 / SFX_BUS_GAIN;`.

Replace the `DEFAULT_VOLUME` / `SFX_BUS_GAIN` pair with:

```ts
/**
 * Default bus levels — the mix as designed. The pause screen's volume
 * controls start here, so opening the game changes nothing until the player
 * touches one.
 */
const DEFAULT_MUSIC_VOLUME = 0.9;
const DEFAULT_SFX_VOLUME = 0.85;
const DEFAULT_MASTER_VOLUME = 0.8;
```

Delete the `const BGM_BUS_GAIN = 0.9;` line entirely, and change the laser scale to:

```ts
/**
 * The laser voice gets an EXTRA attenuation on top of the bus reduction, so
 * its TOTAL gain lands exactly 35% below the original: `SFX_BUS_GAIN *
 * LASER_GAIN_SCALE` = 0.85 * 0.7647 = 0.65. The scale lives on the voice, not
 * on the bus, because the bus already applies its own reduction.
 *
 * It is frozen against the DEFAULT, never against the live effects level: if
 * it followed the slider, the laser would be attenuated twice (once by the
 * voice, once by the bus) and the player would hear the mix shift under them.
 */
const LASER_GAIN_SCALE = 0.65 / DEFAULT_SFX_VOLUME;
```

> The comment above `LASER_GAIN_SCALE` currently mentions `SFX_BUS_GAIN`; update that
> mention to `DEFAULT_SFX_VOLUME` too.

- [ ] **Step 2: Replace the state fields**

In `src/audio/Synth.ts`, the fields are currently:

```ts
  private volume = DEFAULT_VOLUME;
```

Replace with:

```ts
  /** The three user-facing levels. The master one is the `volume` field that
   *  already existed; the other two drive the buses. */
  private musicVolume = DEFAULT_MUSIC_VOLUME;
  private sfxVolume = DEFAULT_SFX_VOLUME;
  private volume = DEFAULT_MASTER_VOLUME;
```

- [ ] **Step 3: The getters and setters**

In `src/audio/Synth.ts`, next to the existing `get masterVolume()` (around line 452), add:

```ts
  /** The music bus level, 0..1. */
  get musicVolume(): number {
    return this.musicVolume;
  }

  /** The effects bus level, 0..1. */
  get sfxVolume(): number {
    return this.sfxVolume;
  }

  /**
   * Set the music level. The bus is left alone while the music is not audible
   * (paused, or still decoding): the next fade picks the new value up, so
   * there is never a click and never a fade to an audible bus mid-pause.
   */
  setMusicVolume(v: number): void {
    this.musicVolume = clamp(v, 0, 1);
    const ctx = this.ctx;
    const bus = this.bgmBus;
    if (!ctx || !bus || !this.bgmAudible) return;
    const now = ctx.currentTime;
    bus.gain.cancelScheduledValues(now);
    bus.gain.setValueAtTime(bus.gain.value, now);
    bus.gain.linearRampToValueAtTime(this.musicVolume, now + 0.05);
  }

  /** Set the effects level. The bus ramps so the change does not click. */
  setSfxVolume(v: number): void {
    this.sfxVolume = clamp(v, 0, 1);
    const ctx = this.ctx;
    const bus = this.sfxBus;
    if (!ctx || !bus) return;
    const now = ctx.currentTime;
    bus.gain.cancelScheduledValues(now);
    bus.gain.setValueAtTime(bus.gain.value, now);
    bus.gain.linearRampToValueAtTime(this.sfxVolume, now + 0.05);
  }
```

> `clamp` and `this.sfxBus` already exist in this file. If `sfxBus` is not a field but a
> local in `buildGraph`, add `private sfxBus: GainNode | null = null;` next to
> `private bgmBus: GainNode | null = null;` and assign it in `buildGraph`.

- [ ] **Step 4: Point the buses at the live values**

In `src/audio/Synth.ts`:

a) In `buildGraph`, change:

```ts
    sfxBus.gain.value = SFX_BUS_GAIN;
```

to:

```ts
    sfxBus.gain.value = this.sfxVolume;
```

b) The `sfxBusGain` getter (around line 443) changes to:

```ts
  /** The live SFX bus gain, for the capture harness. */
  get sfxBusGain(): number {
    return this.sfxBus?.gain.value ?? this.sfxVolume;
  }
```

c) The **four** fade targets of the music bus — `Synth.ts:760`, `:772`, `:848` and
`:862` — all read `BGM_BUS_GAIN`. Change every one of them to `this.musicVolume`:

```ts
      bus.gain.linearRampToValueAtTime(this.musicVolume, now + 0.15);
```

> Verify with `Select-String -Path 'src/audio/Synth.ts' -Pattern 'BGM_BUS_GAIN|SFX_BUS_GAIN|DEFAULT_VOLUME'`
> — **no match** is the expected result.

- [ ] **Step 5: Expose the three volumes in the probe**

In `src/core/Game.ts`, inside the `debug` object, the `audio:` entry reads:

```ts
      audio: () => ({
        ctx: synth.ready ? 'running' : 'none',
        mode: synth.bgmMode,
        track: synth.trackState,
        muted: synth.muted,
        volume: synth.masterVolume,
        sfxBusGain: synth.sfxBusGain,
        laserGainScale: synth.laserGainScale,
        // The laser rides the sfx bus, so this is the number that actually
        // reaches the master: 0.85 * 0.8 = 0.68.
        laserEffectiveGain: synth.sfxBusGain * synth.laserGainScale,
      }),
```

Add three fields (keep everything that is already there):

```diff
         volume: synth.masterVolume,
+        musicVolume: synth.musicVolume,
+        sfxVolume: synth.sfxVolume,
+        masterVolume: synth.masterVolume,
         sfxBusGain: synth.sfxBusGain,
```

- [ ] **Step 6: Typecheck and build**

```powershell
Set-Location 'F:\AI\MM\void-hunter-3d'
npx tsc --noEmit
npx vite build
```

Expected: 0 errors, no output from tsc.

- [ ] **Step 7: Verify with the harness and a probe read**

1. Check the port (4173, else 4174), start `npx vite preview --port <PUERTO>` in the background.
2. Run the harness:

```powershell
node tools/aim-check.mjs "http://localhost:<PUERTO>/?capture=1" aimcheck-volumes
```

Expected: **12/12** — the mix did not change, so no existing check may move.

3. Run a short Playwright script that loads the page, clicks to unlock the audio, waits
   3 s and prints `window.voidHunter.debug.audio()`:

```js
import { launchChromium } from './browser.mjs';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await launchChromium({
  headless: true,
  args: ['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-gpu-sandbox','--no-sandbox','--mute-audio','--autoplay-policy=no-user-gesture-required'],
});
const p = await b.newPage({ viewport: { width: 1280, height: 900 } });
await p.goto('http://localhost:PUERTO/?capture=1', { waitUntil: 'load', timeout: 120000 });
await p.waitForSelector('canvas');
await p.mouse.click(640, 450);
await sleep(3000);
console.log(JSON.stringify(await p.evaluate(() => window.voidHunter?.debug?.audio?.()), null, 2));
await b.close();
```

Expected: `musicVolume` 0.9, `sfxVolume` 0.85, `masterVolume` 0.8, `sfxBusGain` 0.85,
`laserEffectiveGain` 0.65, `ctx` "running".

Close the preview server when done.

- [ ] **Step 8: Record progress**

```powershell
Add-Content -Encoding UTF8 -Path 'F:\AI\MM\void-hunter-3d\docs\superpowers\progress.log' -Value "task 1 synth volume levels complete, $(Get-Date -Format s)"
```

---
