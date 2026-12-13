# Task 7 — Checks del harness (9 → 12) + probe del crosshair

**Contexto:** `brief-00-common.md` (leelo primero). Esta task convierte en checks
automáticos las tres comportamientos nuevos (rumbo fijo de las balas, mira 3D pegada al
cursor, mix de audio) y reemplaza el check que quedó obsoleto.

**Scope:** `src/core/Game.ts` (sólo el probe `debug.crosshair()`) y `tools/aim-check.mjs`.
**Fuera de scope:** cualquier otro archivo.

**Ojo:** `debug.audio()` **ya** expone `sfxBusGain`, `laserGainScale` y
`laserEffectiveGain` (lo hizo la Task 2), y `track.source` ya está en `trackState` (lo
hizo la Task 1). **No los toques.** Sólo falta el probe del crosshair.

---

## Step 1 — El probe `debug.crosshair()`

**Archivo:** `src/core/Game.ts`. Agregá esta entrada al objeto `debug`, junto a la
entrada `audio:` (que ya existe, alrededor de la línea 984):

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

`this._v2` ya existe como scratch (`Game.ts:102`) y `this.canvas` es el
`HTMLCanvasElement` público (`Game.ts:66`). `this.field.crosshair.object` es el sprite
— agregada por la Task 6.

**Ojo con el `project()`:** el sprite vive en `z = Z.player + 0.4` (0.4), o sea 0.4
unidades más cerca de la cámara que el plano de juego donde se proyecta el puntero. Eso
introduce una diferencia de perspectiva de ~1 px en pantalla. El check de abajo usa
tolerancia de 3 px justamente por esto.

---

## Step 1b — El crosshair también se mide en la pantalla de TÍTULO

Por spec, el reticle tiene que verse en **todas** las fases, y el título es la fase
donde más fácil se rompe (el punto de *aim* sí está gateado por fase; el crosshair no).
El check de la Task 7 corre durante la partida, así que agregale una medición en el
título **dentro del mismo check** (siguen siendo 12 checks).

En `tools/aim-check.mjs`, el flujo arranca así:

```js
  await page.goto(url.toString(), { waitUntil: 'load', timeout: 45000 });
  await page.waitForSelector('canvas', { timeout: 20000 });
  await page.keyboard.press('Enter');
  // Let the briefing hand over to live play and the first wave arrive.
  await sleep(5000);

  const box = await page.locator('canvas').boundingBox();
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
```

Reemplazá ese bloque por este (lee el `box` **antes** del Enter, para poder mover el
mouse en la pantalla de título):

```js
  await page.goto(url.toString(), { waitUntil: 'load', timeout: 45000 });
  await page.waitForSelector('canvas', { timeout: 20000 });

  const box = await page.locator('canvas').boundingBox();
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;

  // ---- Crosshair on the title screen.
  //
  // The reticle shows in EVERY phase, and the title is where it is easiest to
  // get wrong: the aim point is phase-gated, the crosshair is not. Measure it
  // here, before the game starts, and assert it again during play.
  const titleMouseX = box.width * 0.55;
  const titleMouseY = box.height * 0.4;
  await page.mouse.move(box.x + titleMouseX, box.y + titleMouseY, { steps: 10 });
  await sleep(600);
  const titleCross = await page.evaluate(() => window.voidHunter?.debug?.crosshair?.() ?? null);

  await page.keyboard.press('Enter');
  // Let the briefing hand over to live play and the first wave arrive.
  await sleep(5000);
```

Y en el check del crosshair (Step 4), cambiá la aserción para que cubra las dos fases:

```js
  const titleErr = titleCross
    ? Math.hypot(titleCross.x - titleMouseX, titleCross.y - titleMouseY)
    : Infinity;
  check(
    'crosshair tracks the mouse',
    !!ch &&
      ch.visible &&
      chErr < 3 &&
      !!titleCross &&
      titleCross.visible &&
      titleErr < 3,
    `play: ${ch ? `${chErr.toFixed(2)} px, visible=${ch.visible}` : 'no probe'}; ` +
      `title: ${titleCross ? `${titleErr.toFixed(2)} px, visible=${titleCross.visible}` : 'no probe'}`,
  );
```

---

## Step 2 — `tools/aim-check.mjs`: sacar el check obsoleto

En `tools/aim-check.mjs` hay que **borrar** tres cosas del check viejo
`shots leave along the nose`:

1. La declaración `const shotErrs = [];` (está junto a `const noseErrs = [];`).
2. El push dentro del barrido:
   ```js
       if (a.shotDeg !== null) {
         shotErrs.push(Math.abs(angDiff(a.shotDeg, (Math.atan2(a.aimY, a.aimX) * 180) / Math.PI)));
       }
   ```
   (esas 3 líneas y el comentario de las 4 líneas que las precede).
3. El bloque final del check:
   ```js
     const worstShot = shotErrs.length ? Math.max(...shotErrs) : Infinity;
     check(
       'shots leave along the nose',
       // Tolerance bumped from 8° → 12° after ...
       shotErrs.length > 0 && worstShot < 12,
       `worst error ${shotErrs.length ? worstShot.toFixed(2) : 'n/a'}° over ${shotErrs.length} samples`,
     );
   ```

Comprobá que no queden referencias a `shotErrs` ni a `worstShot` en el archivo (con un
`Select-String -Pattern 'shotErrs|worstShot'` sobre el archivo: no tiene que dar nada).

### 2b — El mensaje del check `nose tracks the pointer` quedó obsoleto

La Task 3 quitó el suavizado del aim, así que este texto ya no describe lo que pasa:

```js
    `worst error ${worstNose.toFixed(1)}° across ${targets.length} targets ` +
      `(tolerance 20° covers the remaining smoothing lag)`,
```

Reemplazalo por:

```js
    `worst error ${worstNose.toFixed(1)}° across ${targets.length} targets ` +
      `(tolerance 20° covers the frame-timing residual of the pointer projection)`,
```

(Sólo el texto del detalle. La tolerancia de 20° no se toca.)

---

## Step 3 — `tools/aim-check.mjs`: los dos checks nuevos de rumbo

Insertá este bloque **después** del check `laser beam is drawn along the aim` (o sea,
justo antes del bloque que calcula `const diag = await page.evaluate(...)`).

```js
  // ---- Shots keep their heading, and match the aim when the cursor is still.
  //
  // The old "shots leave along the nose" check compared a fired shot's heading
  // against the CURRENT aim. That is wrong for the new behaviour: a shot is
  // frozen at the direction it was fired in, so a moving cursor makes the two
  // disagree by design. Two checks replace it:
  //   1. the heading must never change while the shot is in flight;
  //   2. with a still cursor it must equal the aim it was fired along.
  //
  // Both need a STILL ship. The ship is a critically-damped spring toward the
  // cursor, so it converges; once it is inside the aim deadzone the heading
  // stops rotating and both comparisons become exact instead of racy. So the
  // first thing this block does is wait for the aim to freeze.
  await ensureAlive(page, 'the shot-heading checks');
  await page.mouse.move(cx, cy, { steps: 12 });
  let settled = false;
  for (let i = 0; i < 40; i++) {
    const a1 = await page.evaluate(() => window.voidHunter?.debug?.aim?.() ?? null);
    await sleep(150);
    const a2 = await page.evaluate(() => window.voidHunter?.debug?.aim?.() ?? null);
    if (a1 && a2 && Math.abs(angDiff(a1.aimDeg, a2.aimDeg)) < 0.05) {
      settled = true;
      break;
    }
  }

  // Fire ONE shot and release the mouse BEFORE moving the cursor: the sim
  // polls the fire flag once per frame, so the press has to last long enough
  // to be seen, and no shot may be fired after the aim changes.
  await page.mouse.down();
  await sleep(120);
  await page.mouse.up();
  await sleep(30);
  const shotA = await page.evaluate(() => window.voidHunter?.debug?.aim?.() ?? null);

  // Now jump the cursor sideways, in one step. The aim snaps (no smoothing),
  // so the very next frame points somewhere else entirely.
  await page.mouse.move(cx + box.width * 0.3, cy, { steps: 1 });
  await sleep(140);
  const shotB = await page.evaluate(() => window.voidHunter?.debug?.aim?.() ?? null);

  // A shot's heading is a VECTOR angle (atan2 of the velocity); the aim angle
  // is a MESH rotation. They differ by 90 degrees, so the comparison has to
  // go through atan2(aimY, aimX) — comparing the two raw angles would always
  // report ~90 degrees of error.
  const aimVecDeg = (a) => (Math.atan2(a.aimY, a.aimX) * 180) / Math.PI;
  const drift =
    shotA && shotB && shotA.shotDeg !== null && shotB.shotDeg !== null
      ? Math.abs(angDiff(shotA.shotDeg, shotB.shotDeg))
      : Infinity;
  // The aim has to have actually moved, or the check proves nothing.
  const aimMoved = shotA && shotB ? Math.abs(angDiff(shotA.aimDeg, shotB.aimDeg)) : 0;
  check(
    'shot heading never changes',
    settled && drift < 0.5 && aimMoved > 20,
    `drift ${drift === Infinity ? 'n/a' : drift.toFixed(3) + '°'} while the aim moved ` +
      `${aimMoved.toFixed(1)}° (shot ${shotA?.shotDeg === null || shotA?.shotDeg === undefined ? 'n/a' : shotA.shotDeg.toFixed(1) + '°'}` +
      `${shotB && shotB.shotDeg !== null ? ' → ' + shotB.shotDeg.toFixed(1) + '°' : ''}, settled=${settled})`,
  );

  const restErr =
    shotA && shotA.shotDeg !== null ? Math.abs(angDiff(shotA.shotDeg, aimVecDeg(shotA))) : Infinity;
  check(
    'shot heading matches aim at rest',
    settled && restErr < 1,
    `error ${restErr === Infinity ? 'n/a' : restErr.toFixed(3) + '°'} with a still cursor`,
  );
```

**Por qué el check 2 mide sobre `shotA` y no sobre `shotB`:** `shotB` se lee DESPUÉS de
mover el cursor, así que para entonces el aim ya saltó de lugar y la comparación sería
falsa por diseño. `shotA` se lee en el mismo instante en que el aim estaba congelado, y
el disparo salió con ese mismo aim: ahí la diferencia tiene que ser ~0.

---

## Step 4 — `tools/aim-check.mjs`: los checks de la mira y del mix

Insertá este bloque justo después del bloque del Step 3 (y antes del `const diag = ...`):

```js
  // ---- The crosshair sits on the mouse, in canvas pixels.
  // The tolerance is 3 px, not 1: the reticle lives 0.4 units in front of the
  // play plane, and that offset costs about a pixel of perspective.
  const mouseX = box.width * 0.62;
  const mouseY = box.height * 0.34;
  await page.mouse.move(box.x + mouseX, box.y + mouseY, { steps: 12 });
  await sleep(500);
  const ch = await page.evaluate(() => window.voidHunter?.debug?.crosshair?.() ?? null);
  const chErr = ch ? Math.hypot(ch.x - mouseX, ch.y - mouseY) : Infinity;
  check(
    'crosshair tracks the mouse',
    !!ch && ch.visible && chErr < 3,
    ch ? `offset ${chErr.toFixed(2)} px, visible=${ch.visible}` : 'no crosshair probe',
  );

  // ---- The mix: SFX bus at 0.85, laser scaled a further 0.8.
  const mix = await page.evaluate(() => window.voidHunter?.debug?.audio?.() ?? null);
  const effective = mix ? mix.sfxBusGain * mix.laserGainScale : NaN;
  check(
    'audio mix gains',
    !!mix &&
      Math.abs(mix.sfxBusGain - 0.85) < 1e-6 &&
      Math.abs(mix.laserGainScale - 0.8) < 1e-6 &&
      Math.abs(effective - 0.68) < 1e-6,
    mix
      ? `sfx=${mix.sfxBusGain} laser=${mix.laserGainScale} effective=${effective.toFixed(4)}`
      : 'no audio probe',
  );
```

> `sfxBusGain` viene de un `AudioParam` de 32 bits, así que el harness va a leer
> `0.8500000238418579` en vez de `0.85`. Por eso la tolerancia es `1e-6` y no
> igualdad exacta.

---

## Step 5 — Actualizar la cabecera del harness

`tools/aim-check.mjs` empieza con un docstring que dice:

```
 * The general playtest (`playtest.mjs`) proves the game RUNS. This one proves
 * four specific behaviours, each with a number that can be wrong in a way a
 * screenshot hides:
 *
 *   1. the camera dollied back far enough to frame the whole playfield
 *   2. enemy ships face DOWN the screen (nose toward the player), not tail-first
 *   3. the player's nose tracks the pointer
 *   4. the shots leave along the nose
```

Actualizá la lista para que refleje lo que el harness verifica ahora. Reemplazá el
punto 4 y agregá los que faltan:

```
 *   4. the shots keep the heading they were fired with, and match the aim when
 *      the cursor is still
 *   5. the spatial crosshair sits on the mouse
 *   6. the audio mix is the one we asked for (sfx -15%, laser -35%)
```

El resto del docstring queda como está.

---

## Step 6 — Typecheck y build

```powershell
Set-Location 'F:\AI\MM\void-hunter-3d'
npx tsc --noEmit
npx vite build
```

Esperado: 0 errores, sin output en tsc.

---

## Step 7 — Correr el harness completo (OBLIGATORIO)

1. Comprobá el puerto 4173; si está ocupado usá 4174.
2. Arrancá `npx vite preview --port <PUERTO>` en background.
3. Corré:

```powershell
Set-Location 'F:\AI\MM\void-hunter-3d'
node tools/aim-check.mjs "http://localhost:<PUERTO>/?capture=1" aimcheck-new
```

**Criterio de aceptación: 12/12 checks passed.**

Las 12 filas tienen que ser (con estos nombres exactos):

1. `camera at CAMERA_DISTANCE = 46`
2. `whole 30-unit playfield is inside the frame`
3. `enemies face DOWN the screen` (o `enemies spawn during the check`)
4. `nose tracks the pointer`
5. `ship settles on the cursor`
6. `laser beam is drawn along the aim`
7. `shot heading never changes`
8. `shot heading matches aim at rest`
9. `crosshair tracks the mouse`
10. `audio mix gains`
11. `playfield is not black`
12. `no page errors`

Si alguna falla:

- `shot heading never changes` o `shot heading matches aim at rest` con `settled=false`
  → el aim no se congeló: el `sleep(150)` del bucle de settle puede no alcanzar con el
  rasterizado por software. Subí el presupuesto del bucle (más iteraciones) **sin**
  cambiar las tolerancias de los checks, y volvé a correr. Si aun así no congela,
  reportalo con los valores medidos.
- `crosshair tracks the mouse` con un offset grande → el reticle no está pegado al
  cursor: revisá que `updateMatrixWorld()` esté en `render()` antes de proyectar (lo
  puso la Task 6).
- `audio mix gains` → revisá los valores que imprime el detalle.

**No borres nada** — los directorios `aimcheck-*` están gitignored.

Cerrá el servidor `vite preview` cuando termines.

---

## Step 8 — Registrar el progreso

```powershell
Add-Content -Encoding UTF8 -Path 'F:\AI\MM\void-hunter-3d\docs\superpowers\progress.log' -Value "task 7 harness checks (9 -> 12) complete, $(Get-Date -Format s)"
```

---

## Reporte

Escribí el reporte completo en
`F:\AI\MM\void-hunter-3d\.superpowers\sdd\2026-10-24-ost-loop-volumes-crosshair\task-7-report.md`
con la estructura del brief-00. En el chat devolvé sólo: status, resumen de una línea de
los tests, y concerns.

Pegá en el reporte la salida literal de las 12 filas del harness.

**Criterio de "done":** tsc limpio, vite build limpio, y el harness con **12/12**.
