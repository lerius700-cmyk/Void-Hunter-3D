# Pause Screen Volume Controls — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add three independent volume controls (music / effects / master) to the pause screen, persisted in `localStorage`.

**Architecture:** The `Synth` class grows three user-facing volume levels (`musicVolume`, `sfxVolume`, `masterVolume`) that replace the hard-coded `BGM_BUS_GAIN` / `SFX_BUS_GAIN` / `DEFAULT_VOLUME` constants as the *live* bus gains — the constants survive as the defaults, so opening the game changes nothing. The HUD's pause screen renders three rows of `−` / `+` buttons and reports clicks through a new `HudActions.adjustVolume` hook; the `Game` owns the state, applies it to the `Synth`, repaints the HUD and persists it.

**Tech Stack:** TypeScript 5.6, Three.js r160, Web Audio API, Vite 5, plain DOM + CSS HUD, Playwright harnesses (`tools/aim-check.mjs`, `tools/playtest.mjs`).

**Spec:** `docs/superpowers/specs/2026-10-25-pause-volume-controls-design.md`

## Global Constraints

- **Windows + PowerShell only.** No `&&`, no `ls -la`/`head`/`tail`/`grep`/`wc`. Use `;`, `Get-ChildItem`, `Select-Object`, `Select-String`. Regex patterns in single quotes.
- **No git repo.** A task's "commit" is a line appended to `docs/superpowers/progress.log`:
  ```powershell
  Add-Content -Encoding UTF8 -Path 'F:\AI\MM\void-hunter-3d\docs\superpowers\progress.log' -Value "task N <desc> complete, $(Get-Date -Format s)"
  ```
- **Deleting files is blocked** (`Remove-Item` is rejected). Move instead:
  ```powershell
  New-Item -ItemType Directory -Force -Path 'F:\AI\MM\void-hunter-3d\.superpowers\trash' | Out-Null
  Move-Item -Path '.\tools\tmp-algo.mjs' -Destination 'F:\AI\MM\void-hunter-3d\.superpowers\trash\_trash_tmp-algo.mjs' -Force
  ```
- **Line endings:** LF in `src/audio/Synth.ts`, `src/ui/Hud.ts`, `src/ui/hudTypes.ts`, `src/ui/hud.css`, `src/core/Game.ts`, `tools/aim-check.mjs`. `src/fx/Debris.ts` is CRLF (not touched here).
- **Do not use `Get-Content | ... | Set-Content`** to edit files: without `-Encoding UTF8` it silently corrupts accented characters. Use the `read`/`write`/`edit` tools.
- **Preview server:** port 4173 unless taken (probe first with `try { $c = New-Object Net.Sockets.TcpClient; $c.Connect('127.0.0.1',4173); $c.Close(); 'IN USE' } catch { 'free' }`), then 4174. **Always pass the URL explicitly** to the harnesses.
- **Playwright:** the harnesses must use `tools/browser.mjs` → `launchChromium`, never `chromium.launch` directly.
- **No new dependencies, no new binary assets.** The volume rows are plain DOM.
- `npx tsc --noEmit` has `noUnusedLocals` and `noUnusedParameters` ON: an unused import or variable breaks the build.
- **The existing mix must not change by default:** music bus 0.9, effects bus 0.85, master 0.8, laser voice `LASER_GAIN_SCALE = 0.65 / 0.85`.
- Comments in **English**, explaining the *why*, like the rest of the project.

---

### Task 1: The three volume levels in `Synth`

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

### Task 2: The pause screen's volume rows

**Files:**
- Modify: `src/ui/hudTypes.ts` (the `HudActions` interface)
- Modify: `src/ui/Hud.ts` (the rows, `setVolumes`, the click wiring)
- Modify: `src/ui/hud.css` (the styles)

**Interfaces:**
- Consumes: nothing from Task 1 (the HUD does not know the `Synth`).
- Produces:
  ```ts
  // src/ui/hudTypes.ts
  export type VolumeKey = 'music' | 'sfx' | 'master';
  export interface HudActions {
    // …the existing members…
    adjustVolume(which: VolumeKey, dir: 1 | -1): void;
  }

  // src/ui/Hud.ts
  setVolumes(v: { music: number; sfx: number; master: number }): void;
  ```
  And the DOM it creates:
  ```html
  <div class="vh-hud__vols">
    <div class="vh-hud__vol" data-vol="music">
      <span class="vh-hud__vol-label">MÚSICA</span>
      <button class="vh-hud__vol-btn" data-dir="-1">−</button>
      <b class="vh-hud__vol-val">90%</b>
      <button class="vh-hud__vol-btn" data-dir="1">+</button>
    </div>
    <!-- sfx and master, same shape -->
  </div>
  ```

- [ ] **Step 1: The action type and the interface**

In `src/ui/hudTypes.ts`, add above `export interface HudActions {`:

```ts
/** Which bus a volume control drives. */
export type VolumeKey = 'music' | 'sfx' | 'master';
```

And inside `HudActions`, after `togglePostFx(): void;`:

```ts
  /** A volume control was clicked. `dir` is +1 (louder) or -1 (quieter). */
  adjustVolume(which: VolumeKey, dir: 1 | -1): void;
```

- [ ] **Step 2: The import and the field**

In `src/ui/Hud.ts`, the import at the top reads:

```ts
import type { HudActions, HudPopup, HudState } from './hudTypes';
```

Change it to:

```ts
import type { HudActions, HudPopup, HudState, VolumeKey } from './hudTypes';
```

Add a field next to `private actions: HudActions | null = null;`:

```ts
  /** The percentage readouts of the pause screen's volume rows. */
  private readonly volValues = new Map<VolumeKey, HTMLElement>();
```

- [ ] **Step 3: Build the rows**

In `src/ui/Hud.ts`, add this method right after `mkPause`:

```ts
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
    for (const [key, label, pct] of rows) {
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
      val.textContent = `${pct}%`;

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
```

- [ ] **Step 4: Put the rows on the pause screen**

In `src/ui/Hud.ts`, `mkPause` reads:

```ts
  private mkPause(s: HTMLElement): void {
    this.mkKicker(s, 'SYSTEM HOLD');
    this.mkTitleLine(s, 'PAUSED', 9);
    this.mkLede(s, 'SIMULATION SUSPENDED');
    this.mkHints(s, [
      ['ESC', 'RESUME'],
      ['R', 'RESTART'],
      ['Q', 'QUIT TO TITLE'],
    ]);
    this.mkPrompt(s, 'PRESS ESC TO RESUME');
  }
```

Change it to:

```ts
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
```

- [ ] **Step 5: The setter that paints the values**

In `src/ui/Hud.ts`, add this public method (next to `setScreenInfo`):

```ts
  /** Paint the three volume percentages of the pause screen. */
  setVolumes(v: { music: number; sfx: number; master: number }): void {
    for (const [key, el] of this.volValues) {
      el.textContent = `${Math.round(v[key] * 100)}%`;
    }
  }
```

> `setScreenInfo` exists — put `setVolumes` right after it so the public API of the HUD
> stays together.

- [ ] **Step 6: The styles**

In `src/ui/hud.css`, add at the end of the file:

```css
/* --------------------------------------------------------- pause volumes -- */

/*
 * The pause screen's three volume rows. The grid is
 * [label] [−] [value] [+], so the numbers line up in a column no matter how
 * long the labels are.
 */
.vh-hud__vols {
  display: flex;
  flex-direction: column;
  gap: 0.8cqw;
  width: 66%;
  margin: 0.6cqw 0;
}

.vh-hud__vol {
  display: grid;
  grid-template-columns: 1fr auto 4.2cqw auto;
  align-items: center;
  gap: 1.2cqw;
  padding: 0.5cqw 1.4cqw;
  border: 1px solid rgb(var(--accent-rgb) / 0.22);
  background: rgb(0 0 0 / 0.28);
}

.vh-hud__vol-label {
  font-size: 1.9cqw;
  letter-spacing: 0.22em;
  color: rgb(var(--ink-rgb) / 0.72);
  text-align: left;
}

.vh-hud__vol-btn {
  width: 3.2cqw;
  height: 3.2cqw;
  padding: 0;
  font: inherit;
  font-size: 2.2cqw;
  line-height: 1;
  color: var(--ink);
  background: rgb(var(--accent-rgb) / 0.08);
  border: 1px solid rgb(var(--accent-rgb) / 0.45);
  cursor: pointer;
  transition: color 140ms linear, border-color 140ms linear, background 140ms linear;
}

.vh-hud__vol-btn:hover {
  color: var(--ink);
  background: rgb(var(--accent-rgb) / 0.2);
  border-color: rgb(var(--accent-rgb) / 0.9);
}

.vh-hud__vol-btn:active { background: rgb(var(--accent-rgb) / 0.34); }

.vh-hud__vol-val {
  font-size: 2.3cqw;
  font-weight: 400;
  letter-spacing: 0.06em;
  color: var(--gold);
  text-align: right;
}
```

- [ ] **Step 7: Typecheck and build**

```powershell
Set-Location 'F:\AI\MM\void-hunter-3d'
npx tsc --noEmit
npx vite build
```

Expected: 0 errors, no output from tsc.

> `HudActions` gained a required member, so `Game` no longer compiles until Task 3 wires
> it. **That is expected**: if tsc fails with "Property 'adjustVolume' is missing",
> that is the Task 1 + Task 2 state, and Task 3 fixes it. Do NOT add a stub to make it
> compile — Task 3 is next.

- [ ] **Step 8: Record progress**

```powershell
Add-Content -Encoding UTF8 -Path 'F:\AI\MM\void-hunter-3d\docs\superpowers\progress.log' -Value "task 2 pause volume rows (hud + css) complete, $(Get-Date -Format s)"
```

---

### Task 3: Wiring the controls and persisting them

**Files:**
- Modify: `src/core/Game.ts` (the `HudActions` wiring, the localStorage load/save)

**Interfaces:**
- Consumes: Task 1's `synth.setMusicVolume / setSfxVolume / setVolume` and the getters;
  Task 2's `HudActions.adjustVolume(which, dir)` and `hud.setVolumes({...})`.
- Produces: the feature works end to end — a click changes the volume, the HUD repaints,
  and the value survives a reload.

- [ ] **Step 1: The constant and the helper methods**

In `src/core/Game.ts`, near the other module-level constants, add:

```ts
/** How much one click on a volume control moves the level. */
const VOLUME_STEP = 0.05;

/** Where the three volume levels are persisted. */
const VOLUME_KEY = 'vh3d.volumes';
```

Add these methods to the `Game` class (next to `saveBest`):

```ts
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
```

- [ ] **Step 2: Hook the action into the HUD**

In `src/core/Game.ts`, the `this.hud.bind({...})` block gains one entry, after
`togglePostFx`:

```diff
       togglePostFx: () => {
         this.postFxEnabled = !this.postFxEnabled;
         this.postfx.setEnabled(this.postFxEnabled);
         this.hud.setScreenInfo({ muted: synth.muted, postFx: this.postFxEnabled });
       },
+      adjustVolume: (which, dir) => this.adjustVolume(which, dir),
     });
```

- [ ] **Step 3: Load the stored levels at boot**

In `src/core/Game.ts`, the constructor calls `this.loadBest();` right before
`this.bindUi();`. Add `this.loadVolumes();` next to it:

```diff
     this.best = this.loadBest();
+    this.loadVolumes();
     this.bindUi();
```

> `loadVolumes()` must run **before** the audio graph is built (the graph reads
> `this.sfxVolume`), and the constructor is before that ✓.

- [ ] **Step 4: Repaint the rows when the game pauses**

In `src/core/Game.ts`, `pause()` reads:

```ts
  pause(): void {
    if (this.phase !== 'PLAYING' && this.phase !== 'BOSS_FIGHT') return;
    this.world.phase = this.phase;
    this.setPhase('PAUSED');
    synth.setLowpass(true);
    synth.stopBgm();
  }
```

Change it to:

```ts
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
```

- [ ] **Step 5: Typecheck and build**

```powershell
Set-Location 'F:\AI\MM\void-hunter-3d'
npx tsc --noEmit
npx vite build
```

Expected: 0 errors, no output from tsc. (This task is what makes Task 2's missing
`adjustVolume` compile again.)

- [ ] **Step 6: Verify the whole chain with a script**

1. Check the port, start `npx vite preview --port <PUERTO>` in the background.
2. Run a Playwright script that:
   - loads `http://localhost:<PUERTO>/?capture=1`;
   - waits for the canvas and presses `Enter` to start;
   - waits 4 s;
   - presses `p` to pause and waits 500 ms;
   - reads the three readouts from the DOM
     (`.vh-hud__vol[data-vol="music"] .vh-hud__vol-val`, and the same for `sfx` and
     `master`);
   - clicks `.vh-hud__vol[data-vol="music"] .vh-hud__vol-btn[data-dir="1"]`;
   - waits 300 ms and re-reads the music readout;
   - reads `window.voidHunter.debug.audio()` and
     `JSON.parse(localStorage.getItem('vh3d.volumes'))`;
   - reloads the page, waits, and reads `debug.audio()` again to prove the value
     persisted;
   - prints all of it and closes.

**Expected:**

| Momento | MÚSICA (DOM) | `debug.audio().musicVolume` | localStorage |
|---|---|---|---|
| Al pausar | `90%` | `0.9` | `null` (nada escrito todavía) |
| Después del click en **+** | `95%` | `0.95` | `{"music":0.95,…}` |
| Después del reload | `90%` (el HUD vuelve al default) | `0.95` | `{"music":0.95,…}` |

> The DOM shows `90%` right after the reload because the rows are painted from the
> defaults when the screen is built; the first `pause()` repaints them with the stored
> value. The **probe** is the source of truth for the restored value ✓.

3. Run the harness:

```powershell
node tools/aim-check.mjs "http://localhost:<PUERTO>/?capture=1" aimcheck-volumes-wired
```

Expected: **12/12**.

Close the preview server when done.

- [ ] **Step 7: Record progress**

```powershell
Add-Content -Encoding UTF8 -Path 'F:\AI\MM\void-hunter-3d\docs\superpowers\progress.log' -Value "task 3 volume wiring + persistence complete, $(Get-Date -Format s)"
```

---

### Task 4: The harness check, the README and the final verification

**Files:**
- Modify: `tools/aim-check.mjs` (one new check — 12 → 13)
- Modify: `README.md` (the controls section + one implementation note)

**Interfaces:**
- Consumes: everything from Tasks 1-3.
- Produces: the feature is covered by the harness and documented.

- [ ] **Step 1: The new harness check**

In `tools/aim-check.mjs`, add this block **after** the `audio mix and the OST track`
check and **before** the `playfield is not black` check:

```js
  // ---- The pause screen's volume controls.
  //
  // Three rows, two buttons each: the click has to move the level by one step,
  // the HUD has to repaint, and the mix has to survive a reload.
  await page.keyboard.press('p');
  await sleep(500);
  const readVol = () =>
    page.evaluate(() => {
      const one = (k) =>
        document.querySelector(`.vh-hud__vol[data-vol="${k}"] .vh-hud__vol-val`)?.textContent ?? null;
      return { music: one('music'), sfx: one('sfx'), master: one('master') };
    });
  const volBefore = await readVol();
  const mixBefore = await page.evaluate(() => window.voidHunter?.debug?.audio?.() ?? null);
  await page.click('.vh-hud__vol[data-vol="music"] .vh-hud__vol-btn[data-dir="1"]');
  await sleep(300);
  const volAfter = await readVol();
  const mixAfter = await page.evaluate(() => window.voidHunter?.debug?.audio?.() ?? null);
  const stored = await page.evaluate(() => {
    try {
      return JSON.parse(localStorage.getItem('vh3d.volumes') ?? 'null');
    } catch {
      return null;
    }
  });
  check(
    'the pause screen has three volume controls',
    volBefore.music === '90%' &&
      volBefore.sfx === '85%' &&
      volBefore.master === '80%' &&
      volAfter.music === '95%' &&
      mixBefore &&
      Math.abs(mixBefore.musicVolume - 0.9) < 1e-6 &&
      mixAfter &&
      Math.abs(mixAfter.musicVolume - 0.95) < 1e-6 &&
      stored &&
      Math.abs(stored.music - 0.95) < 1e-6,
    `before ${volBefore.music}/${volBefore.sfx}/${volBefore.master} → after ${volAfter.music}/${volAfter.sfx}/${volAfter.master}, stored=${JSON.stringify(stored)}`,
  );
  // Leave the game running for the checks that follow.
  await page.keyboard.press('p');
  await sleep(300);
```

> The harness opens a fresh browser context, so `localStorage` starts empty and the
> defaults are 90 / 85 / 80 ✓.

- [ ] **Step 2: The README's controls section**

In `README.md`, the "Controles" table has a row for the laser. Add a row right after it:

```
| Volumen | En la pantalla de pausa: `−` / `+` sobre MÚSICA, EFECTOS y MASTER (se guardan) |
```

And in the "Notas de implementación" section, add at the end:

```
**Por qué los volúmenes viven en la pausa y no en el HUD.** El HUD es chrome de
combate: la pausa es el único momento en que el juego no está mirando el campo, y es
ahí donde un control de volumen tiene sentido. Los tres son multiplicadores de su bus
(música / efectos / master) en pasos de 5%, y arrancan en el mix designed —90 / 85 /
80— así que abrir el juego no cambia una sola cosa. El laser no tiene control propio:
es una voz del bus de efectos y su atenuación está congelada contra el default, así
que se mueve con EFECTOS y nunca se atenúa dos veces.
```

> The paragraph above uses the word "designed" in English inside a Spanish sentence.
> Write it as: "arrancan en el mix original —90 / 85 / 80—".

- [ ] **Step 3: The full verification**

```powershell
Set-Location 'F:\AI\MM\void-hunter-3d'
npx tsc --noEmit
npx vite build
```

Then, with the preview running:

```powershell
node tools/aim-check.mjs "http://localhost:<PUERTO>/?capture=1" aimcheck-volumes-final
node tools/playtest.mjs "http://localhost:<PUERTO>/?capture=1" playtest-volumes-final
```

Expected: **13/13** on the aim-check, and the playtest with **0 errors, 0 warnings**.

Then:

```powershell
npm run single
npm run verify
node tools/aim-check.mjs "file:///F:/AI/MM/void-hunter-3d/void-hunter-3d.html" aimcheck-volumes-single
```

Expected: **13/13** against `file://` too, `npm run verify` OK, and the final HTML size
in bytes reported.

Close the preview server when done.

- [ ] **Step 4: Look at the pause screen**

Open `playtest-volumes-final/*.png` and check the paused capture: the three rows have
to be visible under "SIMULATION SUSPENDED", with 90% / 85% / 80%.

- [ ] **Step 5: Record progress**

```powershell
Add-Content -Encoding UTF8 -Path 'F:\AI\MM\void-hunter-3d\docs\superpowers\progress.log' -Value "task 4 volume check + readme + final verification complete, $(Get-Date -Format s)"
```

---

## Self-review

- **Spec coverage:** §3.1 → Task 1 ✓ · §3.2 → Task 2 ✓ · §3.3 + §3.4 → Task 3 ✓ ·
  §6.1 → Task 4 Step 1 ✓ · §6.2 → Task 4 Step 3 ✓ · §7 (out of scope) → nothing to do ✓.
- **Placeholder scan:** no TBD/TODO; every code step carries the literal code ✓.
- **Type consistency:** `VolumeKey` is defined in Task 2 and imported by Task 2 and used
  in Task 3 ✓ · `adjustVolume(which, dir)` has the same signature in `hudTypes.ts`,
  `Hud.ts` and `Game.ts` ✓ · `setVolumes({music, sfx, master})` matches in both files ✓
  · the probe field names (`musicVolume`, `sfxVolume`, `masterVolume`) are the same in
  Task 1, Task 3's script and Task 4's check ✓.
- **Known interaction:** Task 2 leaves the project not compiling (the new required
  `HudActions` member) until Task 3 wires it. That is stated in Task 2 Step 7 and is
  intentional: no stub is allowed.
