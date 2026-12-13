# Task 8 — Verificación final + README + HTML single-file

**Status:** DONE

## Changes made

### `README.md` (9 sub-pasos, 3a a 3i)

- **3a — Sección "Tamaño" (línea ~24-27)** — el párrafo que cerraba la sección pasó de
  "Todo lo demás —geometría, shaders, SFX, música de título/victoria/game-over— sigue
  siendo procedural." a "Todo lo demás —geometría, shaders, SFX— sigue siendo procedural.
  La música de título/victoria/game-over es un loop de 24 s de esa misma grabación."
- **3b — Tabla "Qué cambió respecto del original", fila Audio (línea ~81)** — la celda de
  la columna 3D pasó de "31 SFX chiptune sintetizados en vivo + **OST grabado en Opus**
  en gameplay/boss (embebido) + BGM de 4 canales sintetizado en título/victory/game-over"
  a "31 SFX chiptune sintetizados en vivo + **OST grabado en Opus** (embebido): la pista
  completa de 6:02 en gameplay/boss, y un **loop de 24 s** de la misma canción en
  título/victoria/game-over".
- **3c — Sección "Controles" (líneas ~96-99)** — la fila **Apuntar** pasó a "El mouse —
  la punta de la nave sigue al cursor, sin suavizado: pega en el mismo frame". Se
  agregó la fila nueva `| Mira | Automática — reticle rojo en el punto del puntero (el
  cursor del sistema se oculta) |` inmediatamente después de la fila del Láser.
- **3d — Sección "Puntería" (líneas ~123-136)** — la fila "Morro de la nave" pasó de
  "`aimDeg` directo, con suavizado exponencial (τ ≈ 0.08 s)" a "`aimDeg` directo, **sin
  suavizado**: la nariz pega al cursor en el mismo frame". Se agregó al final de la tabla
  la fila `| Disparos | Salen con el vector del aim en el instante del disparo y **no lo
  corrigen**: el proyectil mantiene su rumbo |`. Después del párrafo que empieza con
  "Dentro de `PLAYER_AIM_DEADZONE` la puntería se congela" se agregó el párrafo nuevo
  "El morro se mueve con el puntero, pero **el proyectil no** …".
- **3e — Sección "Encuadre" (líneas ~140-143)** — `CAMERA_DISTANCE` pasó de 46 a **60**
  (verificado en `src/core/settings.ts:197`); la altura visible pasó de "≈ 35 unidades"
  a "≈ 46 unidades"; y la segunda frase pasó de "Todo se ve a 34/46 de su tamaño
  anterior — las naves dejan de comerse el cuadro." a "El encuadre vuelve al del
  original 2D —las naves dejan de comerse el cuadro—".
- **3f — Sección "Verificación", tabla de checks (líneas ~214-217)** — se borró la fila
  `| shots leave along the nose | … |` y se reemplazó por las cuatro nuevas:
  `shot heading never changes`, `shot heading matches aim at rest`,
  `crosshair tracks the mouse` y `audio mix gains`. El párrafo "Los últimos dos son
  guards de regresión de bugs…" quedó **sin tocar**, como pedía el brief (sigue siendo
  cierto: las dos últimas filas de la tabla son `ship settles on the cursor` y
  `laser beam is drawn along the aim`).
- **3g — Sección "Notas de implementación" (líneas ~294-316)** — se agregaron tres notas
  nuevas, en este orden y posición: después de la nota del OST y antes de la de las
  explosiones:
  1. **Por qué los menús suenan un loop de 24 s y no una pista entera.**
  2. **Por qué el bus de SFX baja y el laser baja todavía más.**
  3. **Por qué la mira es un sprite y no un objeto del mundo.**
- **3h — Sección "Tamaño", el número de archivos (línea ~19-22)** — conteo real
  verificado (ver "Conteo de archivos" más abajo): "1.2 MB · 39 archivos" → "**0.63 MB ·
  47 archivos + el OST + el HTML compilado**" y "los 29 archivos de `src/`" → "los **33**
  archivos de `src/`".
- **3i — Sección "Para jugar" (línea ~37)** — "Ese archivo son **9.3 MB**" → "Ese
  archivo son **9.1 MB**" (tamaño real medido: 9 511 840 bytes = 9.07 MB). En la misma
  sección, la línea del crecimiento ("El crecimiento de 717 KB a 9.3 MB") se actualizó a
  "717 KB a 9.1 MB" para que no contradiga al número de arriba.

### `void-hunter-3d.html` (regenerado)

- Regenerado con `npm run single`. Tamaño final: **9 511 840 bytes** (9289 KB).
- Contenido: 1 `<script>`, 2 `<style>`, 1 `<link>` inline, **0 referencias externas**.

### `docs/superpowers/progress.log`

- Se agregó la línea de completamiento de Task 8.

### Conteo de archivos (base del 3h)

Definición usada: `src/` completo + `tools/` sin los `tmp-*.mjs` de scratch +
archivos de raíz del proyecto (excluyendo `*-out.txt` de scratch) + el `.opus`.
Se excluyen `node_modules/`, `dist/`, las carpetas de capturas de los harnesses
(`aimcheck-*`, `playtest-*`, `*-out/`), `.superpowers/` y el WAV master del OST.

| Conjunto | Conteo |
|---|---|
| `src/` | **33** |
| `tools/` (sin `tmp-*.mjs`) | 6 |
| raíz del proyecto (sin scratch) | 8 |
| `OST/breathe-rave.opus` | 1 |
| **total** | **48** (= **47** sin el OST) |

El README ahora dice 47 archivos + el OST, que es el mismo conjunto excluyendo el
`.opus`. El "1.2 MB" original se cambió por **0.63 MB**: el árbol de fuentes sin el
OST y sin el HTML compilado mide 655 954 bytes exactos (0.63 MB). La tabla de
formatos de audio (línea ~265, `Opus 128k → HTML 9.3 MB`) se dejó **sin tocar**:
mide un experimento histórico de codificación del WAV master, no el artefacto actual.

### `src/` y `tools/`

No se tocaron. No hubo que arreglar nada en ellos.

## Validation run and observed results

- `npx tsc --noEmit` → exit 0, sin output.
- `npx vite build` → exit 0:

```text
vite v5.4.21 building for production...
transforming...
✓ 48 modules transformed.
rendering chunks...
computing gzip size...
dist/index.html                   2.08 kB │ gzip:  1.09 kB
dist/assets/style-DzhldWQY.css   15.28 kB │ gzip:  3.60 kB
dist/assets/three-CuZ-T0YO.js   497.92 kB │ gzip: 127.70 kB
dist/assets/index-CFp9EOfi.js  8,996.90 kB │ gzip: 6,657.47 kB
✓ built in 1.97s
```

- `npm run single` → exit 0:

```text
> void-hunter-3d@2.0.0 single
> node tools/single-file.mjs

vite v5.4.21 building for production...
transforming...
✓ 48 modules transformed.
rendering chunks...
computing gzip size...
dist/index.html  1.97 kB │ gzip:  1.04 kB
dist/app.css    15.28 kB │ gzip:  3.60 kB
dist/app.js  9,494.62 kB │ gzip: 6,785.39 kB
✓ built in 2.28s

single-file build -> F:\AI\MM\void-hunter-3d\void-hunter-3d.html
  9289 KB · 0 external references
```

- `npm run verify` → exit 0:

```text
> void-hunter-3d@2.0.0 verify
> node tools/verify-single.mjs

archivo      9289 KB
<script>     1
<style>      2
<link>       1 (inline)
externos     0

OK — autocontenido
```

### Tamaño exacto en bytes de `void-hunter-3d.html`

```text
9 511 840 bytes   (9.07 MB / 9289 KB)
```

### `node tools/aim-check.mjs "http://localhost:4173/?capture=1" aimcheck-final` → 12/12

Salida literal de las 12 filas (de `aimcheck-final/report.json`):

```text
  PASS  camera at CAMERA_DISTANCE = 60 — camZ=60.00 fov=42
  PASS  whole 30-unit playfield is inside the frame — visible height=46.1 units (was ~26 at the old dolly)
  PASS  enemies face DOWN the screen — 3 live, mean nose-Y=-1.00 (-1 = straight down), 100% down · {"scout":1}
  PASS  nose tracks the pointer — worst error 7.0° across 7 targets (tolerance 20° covers the frame-timing residual of the pointer projection)
  PASS  ship settles on the cursor — ship=(1.1, 3.8) cursor=(3.3, 6.1) gap=3.18u after 0.3s in 1 polls (dead=false hp=26) — was ~400u before the aliasing fix
  PASS  laser beam is drawn along the aim — beam=-46.2° aim=-46.2° (Δ0.00°) active=true
  PASS  shot heading never changes — drift 0.000° while the aim moved 159.3° (shot 160.2° → 160.2°, settled=true)
  PASS  shot heading matches aim at rest — error 0.000° with a still cursor
  PASS  crosshair tracks the mouse — play: 1.00 px, visible=true; title: 0.62 px, visible=true
  PASS  audio mix gains — sfx=0.8500000238418579 laser=0.8 effective=0.6800
  PASS  playfield is not black — {"litRatio":0.999,"info":"31 fps · frame 478 · post on"}
  PASS  no page errors —

=== SUMMARY ===
12/12 checks passed
```

`errors: []` en `aimcheck-final/report.json`. `base: http://localhost:4173/?capture=1`.

### `node tools/aim-check.mjs "file:///F:/AI/MM/void-hunter-3d/void-hunter-3d.html" aimcheck-single` → 12/12

Salida literal de las 12 filas (de `aimcheck-single/report.json`):

```text
  PASS  camera at CAMERA_DISTANCE = 60 — camZ=60.00 fov=42
  PASS  whole 30-unit playfield is inside the frame — visible height=46.1 units (was ~26 at the old dolly)
  PASS  enemies face DOWN the screen — 3 live, mean nose-Y=-1.00 (-1 = straight down), 100% down · {"scout":1}
  PASS  nose tracks the pointer — worst error 7.5° across 7 targets (tolerance 20° covers the frame-timing residual of the pointer projection)
  PASS  ship settles on the cursor — ship=(0.2, 4.3) cursor=(2.9, 5.9) gap=3.14u after 0.6s in 2 polls (dead=false hp=27) — was ~400u before the aliasing fix
  PASS  laser beam is drawn along the aim — beam=-47.5° aim=-47.5° (Δ0.00°) active=true
  PASS  shot heading never changes — drift 0.000° while the aim moved 158.6° (shot 160.7° → 160.7°, settled=true)
  PASS  shot heading matches aim at rest — error 0.000° with a still cursor
  PASS  crosshair tracks the mouse — play: 1.00 px, visible=true; title: 0.62 px, visible=true
  PASS  audio mix gains — sfx=0.8500000238418579 laser=0.8 effective=0.6800
  PASS  playfield is not black — {"litRatio":0.998,"info":"30 fps · frame 435 · post on"}
  PASS  no page errors —

=== SUMMARY ===
12/12 checks passed
```

`errors: []` en `aimcheck-single/report.json`. `base: file:///F:/AI/MM/void-hunter-3d/void-hunter-3d.html`.

### `node tools/playtest.mjs "http://localhost:4173/?capture=1" playtest-final` → 0 errores, 0 warnings

Salida literal del reporte (`playtest-final/report.json`), campos de resultado:

```json
{
 "base": "http://localhost:4173/?capture=1",
 "boot": {
  "hasCanvas": true,
  "w": 506,
  "h": 900,
  "hasGL": true,
  "renderer": "WebGL 2.0 (OpenGL ES 3.0 Chromium)",
  "hasGame": true,
  "fatal": false
 },
 "diag": {
  "info": "31 fps · frame 690 · post off",
  "litPixelRatio": 0.674,
  "meanLuma": 13.9,
  "hudNodes": 188
 },
 "errors": [],
 "warnings": [],
```

`errors: []` y `warnings: []` — **0 errores, 0 warnings**.

<details><summary>Pasos del playtest (literal)</summary>

```text
navigating | http://localhost:4173/?capture=1
canvas mounted |
boot state | {"hasCanvas":true,"w":506,"h":900,"hasGL":true,"renderer":"WebGL 2.0 (OpenGL ES 3.0 Chromium)","hasGame":true,"fatal":false}
screenshot | playtest-final\01-title.png
after start | 48 fps · frame 59 · post on
screenshot | playtest-final\02-briefing.png
screenshot | playtest-final\03-combat.png
screenshot | playtest-final\04-propulsion.png
screenshot | playtest-final\05-bomb.png
running combat, sampling frames… |
screenshot | playtest-final\06-combat-06.png
screenshot | playtest-final\06-combat-12.png
screenshot | playtest-final\06-combat-18.png
screenshot | playtest-final\06-combat-24.png
screenshot | playtest-final\06-combat-30.png
peak live particles | 280
collision probe | {"minDist":21.541592381527444,"friendly":2,"enemies":1,"playerY":-11.578489732147961,"minEnemyY":13.72167173891717,"maxEnemyY":13.72167173891717}
samples=35 alignedFrames=24 minApproach=2.50 |
screenshot | playtest-final\06-late-wave.png
run stats | {"score":5050,"multiplier":1,"highMultiplier":1,"kills":1,"escapes":5,"shotsFired":72,"shotsHit":7,"elapsedS":12.381289553391614,"level":1,"seed":922130307,"enemiesRemaining":8,"phase":"PLAYING"}
screenshot | playtest-final\07-paused.png
screenshot | playtest-final\08-theme-changed.png
screenshot | playtest-final\09-ship-lance.png
screenshot | playtest-final\10-boss-0.png
boss 0 state | {"score":5050,"multiplier":1,"highMultiplier":1,"kills":1,"escapes":5,"shotsFired":72,"shotsHit":7,"elapsedS":15.247956222058118,"level":1,"seed":922130307,"enemiesRemaining":0,"phase":"BOSS_FIGHT"}
screenshot | playtest-final\10-boss-1.png
boss 1 state | {"score":5050,"multiplier":1,"highMultiplier":1,"kills":1,"escapes":5,"shotsFired":72,"shotsHit":7,"elapsedS":16.83128955339136,"level":1,"seed":922130307,"enemiesRemaining":0,"phase":"BOSS_FIGHT"}
screenshot | playtest-final\10-boss-2.png
boss 2 state | {"score":5050,"multiplier":1,"highMultiplier":1,"kills":1,"escapes":5,"shotsFired":72,"shotsHit":7,"elapsedS":18.447956220057936,"level":1,"seed":922130307,"enemiesRemaining":0,"phase":"BOSS_FIGHT"}
screenshot | playtest-final\10-boss-3.png
boss 3 state | {"score":5050,"multiplier":1,"highMultiplier":1,"kills":1,"escapes":5,"shotsFired":72,"shotsHit":7,"elapsedS":20.097956220057842,"level":1,"seed":922130307,"enemiesRemaining":0,"phase":"BOSS_FIGHT"}
post-fx state | 31 fps · frame 690 · post off
diagnostics | {"info":"31 fps · frame 690 · post off","litPixelRatio":0.674,"meanLuma":13.9,"hudNodes":188}
screenshot | playtest-final\10-final.png
```

</details>

### Servidor

`npx vite preview --port 4173` se levantó en background, se usaron los dos
harnesses y se **cerró al terminar** (PIDs 5772 y 10312 detenidos; puerto 4173
verificado libre).

## Assumptions

- El brief decía que el HTML single-file en disco pesaba **734 169 bytes** y que
  después de `npm run single` iba a pesar ~9 MB. En el estado real de partida el
  archivo ya pesaba **9 500 311 bytes** (escrito el 24/10 14:59), no 734 169 — ese
  número corresponde a la build pre-OST que registra `docs/superpowers/progress.log`
  ("task 6 final verification complete (HTML 734107 bytes)"). Se regeneró igual, como
  pide el Step 2, y el resultado es **9 511 840 bytes**.
- Para el conteo de archivos del 3h se usó una definición explícita y reproducible
  (src + tools sin scratch + raíz del proyecto + el `.opus`), documentada arriba. No
  hay repo git, así que no hay forma de recuperar la base exacta del "39" histórico.
- El "1.2 MB" del encabezado no era derivable del árbol actual. Se cambió por
  **0.63 MB**, que sí es medible: 655 954 bytes = `src/` + `tools/` (sin scratch) +
  archivos de raíz, sin el OST y sin el HTML compilado.
- La tabla de formatos de audio (línea ~265) se dejó sin tocar: mide el
  experimento histórico de codificación (WAV/FLAC/MP3/Opus → HTML), no el artefacto
  actual, y cambiarlo falsearía esa medición.
- La línea "El crecimiento de 717 KB a 9.3 MB" se actualizó a "9.1 MB" porque
  describe el mismo artefacto que el 3i; dejarla con 9.3 MB habría contradicho al
  número de arriba.
- El párrafo "Los últimos dos son guards de regresión de bugs…" se dejó sin tocar,
  tal como indica el brief: las dos últimas filas de la tabla siguen siendo
  `ship settles on the cursor` (proyección del puntero) y `laser beam is drawn
  along the aim` (haz del láser).

## Blockers / remaining risks

- none
