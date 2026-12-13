# Task 4

The harness check, the README and the final verification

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

**2a.** In `README.md`, the "Controles" table has a row for the laser. Add a row right after it:

```
| Volumen | En la pantalla de pausa: `−` / `+` sobre MÚSICA, EFECTOS y MASTER (se guardan) |
```

**2b.** In the same README, the note about the SFX bus still cites a constant that the
Task 1 renamed. It reads:

```
**Por qué el bus de SFX baja y el laser baja todavía más.** `SFX_BUS_GAIN` (0.85) baja
```

Change `SFX_BUS_GAIN` to `DEFAULT_SFX_VOLUME` (the constant is now called that), and
leave the rest of the paragraph alone:

```
**Por qué el bus de SFX baja y el laser baja todavía más.** `DEFAULT_SFX_VOLUME` (0.85) baja
```

**2c.** In the spec `docs/superpowers/specs/2026-10-25-pause-volume-controls-design.md`,
the verification table asserts the stored value with a strict equality:

```
| Después del click en **+** | `95%` | `0.95` | `{"music":0.95,…}` |
```

The real stored value is `0.9500000000000001` (IEEE-754: `0.9 + 0.05`), so the literal
is false. Rewrite that row's last cell as `{"music":0.95…}` (the ellipsis marks the
float tail) and add, right under the table:

```
> El valor guardado es `0.9500000000000001` y no `0.95`: IEEE-754 no cae exacto al
> sumar `0.9 + 0.05`. Los checks comparan con epsilon (`< 1e-6`), como el resto del
> proyecto, y la deriva está acotada por el clamp a [0,1].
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
