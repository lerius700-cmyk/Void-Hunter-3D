# Task 2

The pause screen's volume rows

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
