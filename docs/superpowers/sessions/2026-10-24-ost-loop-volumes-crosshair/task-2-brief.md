# Task 2 — Volúmenes: SFX −15%, laser −35% (total)

**Contexto:** `brief-00-common.md` (leelo primero). Esta task baja el volumen de los
efectos: todo el bus de SFX un 15% más bajo, y la voz del laser (click derecho) un 35%
más baja en total.

**Scope:** `src/audio/Synth.ts` (constantes, voz del laser, getters) y `src/core/Game.ts`
(sólo el probe `debug.audio()`, para poder verificar los valores desde el harness).
**Fuera de scope:** cualquier otro archivo. `BGM_BUS_GAIN` no se toca: el BGM no baja.

---

## Valores exactos (no los cambies)

| Constante | Valor | Significado |
|---|---|---|
| `SFX_BUS_GAIN` | `0.85` | todo el bus de efectos: −15% |
| `LASER_GAIN_SCALE` | `0.8` | extra −20% **sólo** sobre la voz del laser |
| efectivo del laser | `0.68` | `0.85 × 0.8` = −35% respecto del original |

El laser **ya** viaja por `sfxBus`, así que el scale extra se aplica a la ganancia de la
voz, no al bus: no se toca `sfxBus.gain`.

---

## Step 1 — Las dos constantes

En `src/audio/Synth.ts`, reemplazá:

```ts
const SFX_BUS_GAIN = 1;
```

por:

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

**Acertate con el contexto:** el `const SFX_BUS_GAIN = 1;` está justo debajo de
`const DEFAULT_VOLUME = 0.8;` y arriba de `const BGM_BUS_GAIN = 0.9;`. Reemplazá **sólo**
la línea del SFX; `DEFAULT_VOLUME` y `BGM_BUS_GAIN` quedan como están.

---

## Step 2 — La voz sostenida del laser

En `startLaser()`, reemplazá:

```ts
    vgain.gain.linearRampToValueAtTime(0.22 * gain, now + LASER_FADE_IN_S);
```

por:

```ts
    vgain.gain.linearRampToValueAtTime(
      0.22 * gain * LASER_GAIN_SCALE,
      now + LASER_FADE_IN_S,
    );
```

---

## Step 3 — El zap por tick del laser

En `laserTick()`, reemplazá la llamada a `square`:

```ts
      square(rc, 1400 * clamp(pitch, 0.25, 4), 0.028, 0.1 * clamp(gain, 0, 4), {
        duty: 0.12,
        slideTo: 700,
        attack: 0.0008,
      });
```

por:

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

---

## Step 4 — Getters para el harness

En `src/audio/Synth.ts`, agregá estos dos getters **junto a `bgmPlaying`** (que ya
existe en la clase):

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

---

## Step 5 — Exponerlos en el probe de `Game.debug.audio()`

En `src/core/Game.ts`, el probe `audio:` (está alrededor de la línea 984) hoy devuelve
`{ ctx, mode, track, muted, volume }`. Agregá tres campos:

```diff
       audio: () => ({
         ctx: synth.ready ? 'running' : 'none',
         mode: synth.bgmMode,
         track: synth.trackState,
         muted: synth.muted,
         volume: synth.masterVolume,
+        sfxBusGain: synth.sfxBusGain,
+        laserGainScale: synth.laserGainScale,
+        // The laser rides the sfx bus, so this is the number that actually
+        // reaches the master: 0.85 * 0.8 = 0.68.
+        laserEffectiveGain: synth.sfxBusGain * synth.laserGainScale,
       }),
```

**Único cambio en `Game.ts`.** No toques nada más de ese archivo.

---

## Step 6 — Typecheck y build

```powershell
Set-Location 'F:\AI\MM\void-hunter-3d'
npx tsc --noEmit
npx vite build
```

Esperado: 0 errores, sin output en tsc.

---

## Step 7 — Verificación con el probe (OBLIGATORIA)

1. Comprobá el puerto 4173; si está ocupado usá 4174.
2. Arrancá `npx vite preview --port <PUERTO>` en background.
3. Corré un script Playwright (usá `tools/browser.mjs` → `launchChromium`, flags del
   harness) que:
   - cargue `http://localhost:<PUERTO>/?capture=1`;
   - espere el canvas y haga un click para desbloquear el audio;
   - espere ~3 s;
   - imprima `window.voidHunter.debug.audio()`;
   - encienda el laser con **click derecho** y espere ~1 s, y vuelva a imprimir el probe;
   - cierre.

Si el script no lo tenés a mano, escribilo como `tools/tmp-volumes.mjs` (ESM, `import
{ launchChromium } from './browser.mjs'` — ojo: el import relativo es `'./browser.mjs'`
porque el archivo vive en `tools/`).

**Criterios de aceptación:**

| Campo | Valor esperado |
|---|---|
| `sfxBusGain` | `0.85` |
| `laserGainScale` | `0.8` |
| `laserEffectiveGain` | `0.68` |

- `sfxBusGain` tiene que dar `0.85` **también con el laser encendido** (si te da otra
  cosa, es que el bus se modifica en otro lado: buscá `sfxBus.gain` en `Synth.ts` y
  reportalo).
- `errors` (si el script captura `pageerror` / `console.error`) tiene que ser `[]`.
- Con el laser encendido el probe **no** puede crashear: `ctx` sigue en `'running'`.

**No borres el script** — movélo a `.superpowers/trash/` con prefijo `_trash_` (el borrado
está bloqueado).

---

## Step 8 — Registrar el progreso

```powershell
Add-Content -Encoding UTF8 -Path 'F:\AI\MM\void-hunter-3d\docs\superpowers\progress.log' -Value "task 2 audio mix (sfx -15%, laser -35%) complete, $(Get-Date -Format s)"
```

---

## Reporte

Escribí el reporte completo en
`F:\AI\MM\void-hunter-3d\.superpowers\sdd\2026-10-24-ost-loop-volumes-crosshair\task-2-report.md`
con la estructura del brief-00. En el chat devolvé sólo: status, resumen de una línea de
los tests, y concerns.

**Criterio de "done":** tsc limpio, vite build limpio, y los tres valores del probe
(`0.85` / `0.8` / `0.68`) con el laser encendido.
