# Task 7 — Fix round 1/5

Contexto común: `brief-00-common.md`. Requisitos originales: `task-7-brief.md`.
Reporte original: `task-7-report.md`.

La revisión confirmó el spec y la calidad (12/12 en verde), pero encontró **dos huecos
de robustez** que pueden dejar pasar un falso verde. Son dos cambios de una línea.
Aplicá los 3 cambios, re-verificá, y **agregá** una sección de fix al final de
`task-7-report.md`.

Sólo tocás `tools/aim-check.mjs`.

---

## F1 — Importante: el check de audio pasa con el grafo de audio muerto

**Archivo:** `tools/aim-check.mjs`, el check `audio mix gains`.

`Synth.sfxBusGain` devuelve la **constante** `SFX_BUS_GAIN` cuando `sfxBus` todavía no
existe (`Synth.ts:440-442`: `return this.sfxBus?.gain.value ?? SFX_BUS_GAIN;`). O sea:
si el grafo de audio no llegó a crearse, el getter devuelve 0.85 igual y el check pasa
igual — sin que haya sonido.

**Fix:** la aserción tiene que exigir que el contexto de audio esté corriendo. Cambiá
la condición del check a:

```js
  check(
    'audio mix gains',
    !!mix &&
      mix.ctx === 'running' &&
      Math.abs(mix.sfxBusGain - 0.85) < 1e-6 &&
      Math.abs(mix.laserGainScale - 0.8) < 1e-6 &&
      Math.abs(effective - 0.68) < 1e-6,
```

Y agregá `ctx` al detalle, para que se vea en qué estado estaba:

```js
    mix
      ? `ctx=${mix.ctx} sfx=${mix.sfxBusGain} laser=${mix.laserGainScale} effective=${effective.toFixed(4)}`
      : 'no audio probe',
```

---

## F2 — Importante: el check de rumbo no exige que la bala sea nueva

**Archivo:** `tools/aim-check.mjs`, el bloque de los checks de rumbo.

Hoy el bloque dispara y mide, pero **no comprueba que el disparo haya creado una bala
nueva**. Si quedara una bala vieja viva en el campo, `drift` podría dar 0 sin que
hubiera hubo disparo nuevo: el check passaría sin estar midiendo lo que dice medir.

`debug.aim()` ya expone lo necesario: `shotsFired` (cuántos disparos hizo el jugador)
y `shotAge` (la edad de la bala más nueva).

**Fix:** leer el estado **antes** del disparo y comparar.

Agregá esta lectura justo **antes** del `await page.mouse.down();`:

```js
  // The check needs a NEW shot: an old bullet still in flight would also
  // report a zero drift. `shotsFired` counts the shots the player has taken
  // and `shotAge` is the age of the newest one.
  const before = await page.evaluate(() => window.voidHunter?.debug?.aim?.() ?? null);
```

Y, después de leer `shotA`, calculá:

```js
  const freshShot =
    !!before &&
    !!shotA &&
    shotA.shotsFired > before.shotsFired &&
    shotA.shotAge !== null &&
    shotA.shotAge < 0.3;
```

Después, **sumá `freshShot`** a la condición de los dos checks de rumbo:

```js
  check(
    'shot heading never changes',
    settled && freshShot && drift < 0.5 && aimMoved > 20,
    `drift ${drift === Infinity ? 'n/a' : drift.toFixed(3) + '°'} while the aim moved ` +
      `${aimMoved.toFixed(1)}° (shot ${shotA?.shotDeg === null || shotA?.shotDeg === undefined ? 'n/a' : shotA.shotDeg.toFixed(1) + '°'}` +
      `${shotB && shotB.shotDeg !== null ? ' → ' + shotB.shotDeg.toFixed(1) + '°' : ''}, settled=${settled}, fresh=${freshShot})`,
  );
```

```js
  check(
    'shot heading matches aim at rest',
    settled && freshShot && restErr < 1,
    `error ${restErr === Infinity ? 'n/a' : restErr.toFixed(3) + '°'} with a still cursor` +
      ` (fresh=${freshShot}, age=${shotA?.shotAge === null || shotA?.shotAge === undefined ? 'n/a' : shotA.shotAge.toFixed(3) + 's'})`,
  );
```

> `shotAge < 0.3` es holgado a propósito: el cooldown de disparo es 0.1 s y la bala
> más nueva tiene entre 0 y 0.1 s de edad cuando se la lee. El 0.3 s sólo descarta una
> bala vieja.

---

## F3 — Menor: comentario obsoleto

**Archivo:** `tools/aim-check.mjs`, línea ~173.

Hay un comentario que todavía dice que los disparos "follow the nose". Como ese check
ya no existe, el comentario quedó pegado al bloque equivocado. Buscá la frase
`shots follow the nose` y reemplazala por algo que describa lo que el bloque hace ahora
(el aim sigue al puntero durante el barrido). Si la frase está en un comentario de
varias líneas, ajustá **sólo** esa línea.

---

## Verificación (obligatoria)

```powershell
Set-Location 'F:\AI\MM\void-hunter-3d'
npx tsc --noEmit
npx vite build
```

Y el harness (necesitás `npx vite preview` en background; usá 4173 si está libre, si no
4174, y pasá la URL explícita):

```powershell
node tools/aim-check.mjs "http://localhost:<PUERTO>/?capture=1" aimcheck-task-7-fix1
```

**Criterio:** sigue en **12/12**, y ahora además:

- el detalle de `audio mix gains` muestra `ctx=running`;
- el detalle de los dos checks de rumbo muestra `fresh=true` y la edad de la bala.

**Comprobación negativa (importante):** verificá que el check `audio mix gains` **no
pasa** si el contexto no está corriendo. La forma barata: en el harness, el `ctx`
aparece en el detalle — si algún día se rompe, el check tiene que caerse. No hace falta
romper nada a propósito para probarlo; alcanza con que la aserción incluya la condición.

Cerrá el servidor `vite preview` cuando termines.

---

## Reporte

**Agregá** al FINAL de `task-7-report.md` una sección:

```md
## Fix round 1/5

- F1 — <qué cambiaste, archivo:línea>
- F2 — <...>
- F3 — <...>

### Validation after the fix
- `npx tsc --noEmit` → exit 0, sin output
- `npx vite build` → exit 0
- aim-check → <las 12 filas, literal>
```

**En el chat devolvé SOLO:** status, un resumen de una línea de los tests, y los concerns.
