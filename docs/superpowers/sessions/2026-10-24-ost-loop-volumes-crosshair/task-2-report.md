# Task 2 — Volúmenes: SFX −15%, laser −35% (total)

**Status:** DONE

## Changes made

### `src/audio/Synth.ts`

- **`src/audio/Synth.ts:46-62`** — Las dos constantes. `const SFX_BUS_GAIN = 1;` → `0.85`
  con el docblock "Everything on the sfx bus — explosions, shots, hits, UI — sits 15% quieter
  than it used to, so the recorded OST is not fighting the effects." Se agrega
  `const LASER_GAIN_SCALE = 0.8;` con el docblock que explica el
  `SFX_BUS_GAIN * LASER_GAIN_SCALE` = 0.68. `DEFAULT_VOLUME = 0.8` y
  `BGM_BUS_GAIN = 0.9` quedan **sin tocar** (el BGM no baja).
- **`src/audio/Synth.ts:661-664`** — `startLaser()`: el fade-in de la voz sostenida
  pasa de `0.22 * gain` a `0.22 * gain * LASER_GAIN_SCALE` (multi-línea, formato
  Prettier del proyecto).
- **`src/audio/Synth.ts:715-724`** — `laserTick()`: la llamada a `square` multiplica
  la amplitud por `LASER_GAIN_SCALE`:
  `0.1 * clamp(gain, 0, 4) * LASER_GAIN_SCALE`.
- **`src/audio/Synth.ts:438-447`** — Dos getters nuevos, junto a `bgmMode` (que es
  donde está `bgmPlaying`):
  - `get sfxBusGain(): number` → `this.sfxBus?.gain.value ?? SFX_BUS_GAIN`
  - `get laserGainScale(): number` → `LASER_GAIN_SCALE`

### `src/core/Game.ts`

- **`src/core/Game.ts:984-995`** — Único cambio del archivo: el probe
  `debug.audio()` agrega tres campos — `sfxBusGain`, `laserGainScale` y
  `laserEffectiveGain` (este último = `synth.sfxBusGain * synth.laserGainScale`,
  con el comentario que explica que el laser ya viaja por el bus de SFX).
  Ningún otro punto de `Game.ts` fue tocado.

Sin otras modificaciones en el repo. Fin de línea LF preservado en ambos archivos
(`Synth.ts`: 0 CRLF / 1101 LF; `Game.ts`: 0 CRLF / 1119 LF).

## Validation run and observed results

### Typecheck

- `npx tsc --noEmit` → exit 0, **sin output**.

### Build

- `npx vite build` → exit 0:
  ```
  vite v5.4.21 building for production...
  transforming...
  ✓ 47 modules transformed.
  rendering chunks...
  computing gzip size...
  dist/index.html                 2.08 kB │ gzip:   1.09 kB
  dist/assets/style-CNqDFqcg.css  15.16 kB │ gzip:   3.57 kB
  dist/assets/three-7bhRIAot.js  490.46 kB │ gzip: 126.11 kB
  dist/assets/index-DbkSaxkR.js 8,995.10 kB │ gzip: 6,656.73 kB
  ✓ built in 1.97s
  ```

### Probe con el laser encendido (OBLIGATORIO)

Puerto 4173 libre → `npx vite preview --port 4173` en background; harness ESM
temporal en `tools/tmp-volumes.mjs` usando `launchChromium` de `tools/browser.mjs`
con los flags del harness (`--use-gl=angle --use-angle=swiftshader
--enable-unsafe-swiftshader --disable-gpu-sandbox --no-sandbox --mute-audio`).

El harness: carga `http://localhost:4173/?capture=1`, espera el canvas, click
izquierdo para desbloquear el audio, `Enter` para pasar a gameplay, **mantiene el
click derecho presionado** (para que la voz sostenida del laser esté realmente
sonando) y samplea el probe.

Salida literal:
```
before laser  : {"ctx":"running","mode":"title","track":{"ready":true,"playing":true,"decoding":false,"broken":false,"active":true,"source":"loop"},"muted":false,"volume":0.8,"sfxBusGain":0.8500000238418579,"laserGainScale":0.8,"laserEffectiveGain":0.6800000190734864}
during laser  : {"ctx":"running","mode":"gameplay","track":{"ready":true,"playing":true,"decoding":false,"broken":false,"active":true,"source":"full"},"muted":false,"volume":0.8,"sfxBusGain":0.8500000238418579,"laserGainScale":0.8,"laserEffectiveGain":0.6800000190734864}
aim           : {"laserActive":true,"phase":"PLAYING"}
errors        : []
PASS  before.sfxBusGain == 0.85
PASS  before.laserGainScale == 0.8
PASS  before.laserEffectiveGain == 0.68
PASS  during.ctx == running
PASS  during.sfxBusGain == 0.85
PASS  during.laserGainScale == 0.8
PASS  during.laserEffectiveGain == 0.68
PASS  laser was actually active
PASS  errors == []

PASS — audio mix constants correct
```

Criterios de aceptación del brief, verificados:

| Campo | Valor leído | Esperado | ✓ |
|---|---|---|---|
| `sfxBusGain` | `0.8500000238418579` | `0.85` | ✓ |
| `laserGainScale` | `0.8` | `0.8` | ✓ |
| `laserEffectiveGain` | `0.6800000190734864` | `0.68` | ✓ |

- `sfxBusGain` da `0.85` **también con el laser encendido** — el bus no se
  modifica en ningún otro lado. Un grep de `sfxBus` en `src/` confirma que
  `sfxBus.gain` se escribe en un único sitio (`Synth.ts:380`, `buildGraph`); no
  hay modulación runtime del bus.
- `errors` = `[]` (sin `pageerror` ni `console.error`).
- Con el laser encendido el probe no crashea: `ctx` sigue en `'running'`,
  `laserActive: true`, `phase: 'PLAYING'`.

Nota sobre la representación numérica: `AudioParam.gain.value` es un float32,
por eso `0.85` se lee como `0.8500000238418579` y `0.68` como
`0.6800000190734864`. El harness compara con tolerancia `1e-6` (precisión
float32) en vez de igualdad exacta.

### Aim-check (regresión)

- `node tools/aim-check.mjs "http://localhost:4173/?capture=1" aimcheck-task2` →
  **9/9 checks passed**, `errors: []` (reporte en `report.json`):
  ```
  camera at CAMERA_DISTANCE = 60                ok  camZ=60.00 fov=42
  whole 30-unit playfield is inside the frame   ok  visible height=46.1 units
  enemies face DOWN the screen                  ok  3 live, mean nose-Y=-1.00, 100% down
  nose tracks the pointer                        ok  worst error 7.2° across 7 targets
  shots leave along the nose                    ok  worst error 0.00° over 7 samples
  ship settles on the cursor                    ok  gap=3.15u after 0.6s (dead=false hp=28)
  laser beam is drawn along the aim             ok  beam=-44.5° aim=-44.5° (Δ0.00°) active=true
  playfield is not black                        ok  {"litRatio":0.999}
  no page errors                                ok
  ```

### Progreso

- `docs/superpowers/progress.log` →
  `task 2 audio mix (sfx -15%, laser -35%) complete, 2026-10-25T00:51:54`

### Limpieza

- `tools/tmp-volumes.mjs` movido a
  `.superpowers/trash/_trash_tmp-volumes.mjs` (el borrado está bloqueado; no se
  eliminó nada).
- `aimcheck-task2/` (artefactos del aim-check) movido a
  `.superpowers/trash/_trash_aimcheck-task2`.
- Servidor `vite preview` (puerto 4173) **cerrado**: puerto verificado libre
  después de detener los procesos node.

## Assumptions

- El extra −20% del laser se aplica **sólo** a la voz del laser
  (`startLaser` + `laserTick`), como pide el brief. Ninguna otra receta de SFX
  cambió: `SFX_BUS_GAIN` baja el bus completo un 15%, y las recetas siguen
  usando sus ganancias relativas originales.
- El bus de SFX no se modula en runtime: el probe lo confirma con y sin laser.
  `sfxBus.gain` se escribe una sola vez, en `buildGraph`.
- La comparación del harness usa tolerancia `1e-6` por la representación
  float32 de `AudioParam.gain.value`, no igualdad exacta.
- El harness entra en gameplay (`Enter`) antes de disparar el laser, para que
  la voz sostenida arranque de verdad y no sólo el flag de input.

## Blockers / remaining risks

- **none** dentro del scope de esta task.
- Nota (fuera de scope, **no** modificada): el `debug.audio()` expone
  `sfxBusGain` leyendo `sfxBus.gain.value`, que es float32; por eso el valor
  observado no es exactamente `0.85` en punto flotante. Es cosmético y no
  afecta el mix real del audio.
