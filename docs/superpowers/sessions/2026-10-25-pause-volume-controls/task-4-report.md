# Task 4 — The harness check, the README and the final verification

**Status:** DONE_WITH_CONCERNS

> `DONE_WITH_CONCERNS` y no `DONE` por **una sola cosa**, que no es de esta task:
> el check preexistente `shot heading matches aim at rest` falló **una vez de tres**
> corridas con `error 3.926°` (tolerancia 1°) y pasó en las otras dos con
> `error 0.000°`. Es un flake de timing bajo render por software, ya documentado
> en `.superpowers/sdd/2026-10-24-ost-loop-volumes-crosshair/task-7-brief.md:357-361`.
> **No se tocó ninguna tolerancia** (fuera de scope, y la regla del brief lo prohíbe).
> Detalle en "Blockers / remaining risks".

## Changes made

### `tools/aim-check.mjs` — el check nuevo (12 → 13)

- `tools/aim-check.mjs:444-485` — bloque nuevo `// ---- The pause screen's volume controls.`,
  insertado **después** del check `audio mix and the OST track` y **antes** del
  `playfield is not black`, tal como pedía el brief. Contenido verbatim del brief:
  - pausa con `page.keyboard.press('p')` + `sleep(500)`;
  - `readVol()` lee los tres porcentajes del DOM con
    `.vh-hud__vol[data-vol="…"] .vh-hud__vol-val`;
  - `mixBefore` / `mixAfter` leen `window.voidHunter?.debug?.audio?.()`;
  - click en `.vh-hud__vol[data-vol="music"] .vh-hud__vol-btn[data-dir="1"]`;
  - `stored` parsea `localStorage['vh3d.volumes']` con `try/catch`;
  - `check('the pause screen has three volume controls', …)` con las 9 condiciones y
    el epsilon `< 1e-6` en las tres comparaciones numéricas;
  - al final, un segundo `page.keyboard.press('p')` + `sleep(300)` para **dejar el
    juego corriendo** para los checks que siguen.
- No se tocó ninguna otra línea del harness. El conteo de checks pasó de **12 a 13**.

### `README.md`

- `README.md:99` — **2a**, fila nueva en la tabla de "Controles", justo después de
  la del láser:
  ```
  | Volumen | En la pantalla de pausa: `−` / `+` sobre MÚSICA, EFECTOS y MASTER (se guardan) |
  ```
- `README.md:304` — **2b**, la nota del bus de SFX ahora cita la constante renombrada:
  `` `DEFAULT_SFX_VOLUME` (0.85) `` en lugar de `` `SFX_BUS_GAIN` (0.85) ``.
  El resto del párrafo quedó intacto.
- `README.md:381-388` — la nota nueva al final de "Notas de implementación":
  **"Por qué los volúmenes viven en la pausa y no en el HUD."**, con la redacción
  corregida que pide el brief (`arrancan en el mix original —90 / 85 / 80—`, no
  "mix designed").

### `docs/superpowers/specs/2026-10-25-pause-volume-controls-design.md`

- `docs/superpowers/specs/2026-10-25-pause-volume-controls-design.md:201-202` — **2c**,
  la aserción con igualdad estricta `localStorage['vh3d.volumes'].music === 0.95`
  pasó a `localStorage['vh3d.volumes'].music` es `0.95…`.
- `docs/superpowers/specs/2026-10-25-pause-volume-controls-design.md:208-210` — la
  nota con el bloquequote sobre IEEE-754 (`0.9500000000000001`), el epsilon `< 1e-6`
  y el clamp a [0,1].

> **Desvío documentado respecto del brief (2c).** El brief describe una fila de tabla
> de verificación `` | Después del click en **+** | `95%` | `0.95` | `{"music":0.95,…}` | ``.
> **Esa tabla no existe en el spec**: la sección 6.1 del spec es una lista numerada
> (líneas 196-206), no una tabla, y el único lugar del spec que afirma el valor
> guardado con igualdad estricta es el punto 5 de esa lista. Se aplicó la
> **corrección de fondo** (el valor real no es `0.95` exacto) sobre el punto que
> realmente existe, con el texto del bloquequote verbatim del brief. El contenido
> pedido queda entero y la tabla inexistente no se inventó.

### `docs/superpowers/progress.log`

- Se agregó la línea de completamiento (Step 5 del brief):
  ```
  task 4 volume check + readme + final verification complete, 2026-10-25T21:40:37
  ```

### Archivos generados / regenerados

- `void-hunter-3d.html` — regenerado con `npm run single`.
- `dist/` — regenerado con `npx vite build`.

### Fin de línea

Verificado con un conteo de bytes sobre los tres archivos editados: **LF puro, 0 CRLF,
sin BOM**. Los acentos se comprobaron explícitamente (`música`, `volúmenes`,
`Puntería`, `−`, `chrome`, `combate`, `atenuación`, la nota IEEE-754 del spec): todos
intactos. No se usó `Get-Content | Set-Content` en ningún momento.

## Validation run and observed results

### Typecheck y build

- `npx tsc --noEmit` → exit 0, sin output.
- `npx vite build` → exit 0:
  ```
  vite v5.4.21 building for production...
  transforming...
  ✓ 48 modules transformed.
  rendering chunks...
  computing gzip size...
  dist/index.html                 2.08 kB │ gzip:     1.09 kB
  dist/assets/style-BHycmphp.css  16.26 kB │ gzip:     3.74 kB
  dist/assets/three-CuZ-T0YO.js  497.92 kB │ gzip:   127.70 kB
  dist/assets/index-COMRr67Q.js 8,999.87 kB │ gzip: 6,658.21 kB
  ✓ built in 1.92s
  ```

### aim-check sobre `http://localhost:4173/?capture=1`

Preview server: `npx vite preview --port 4173 --strictPort` (4173 estaba libre;
4174 también libre, no hizo falta). URL pasada explícita al harness.

**Corrida 1 — 12/13 (el flake):**
```
  PASS  camera at CAMERA_DISTANCE = 60 — camZ=60.00 fov=42
  PASS  whole 30-unit playfield is inside the frame — visible height=46.1 units
  PASS  enemies face DOWN the screen — 3 live, mean nose-Y=-1.00, 100% down
  PASS  nose tracks the pointer — worst error 5.2° across 7 targets
  PASS  ship settles on the cursor — gap=3.41u after 0.6s in 2 polls
  PASS  laser beam is drawn along the aim — beam=-45.6° aim=-45.6° (Δ0.00°)
  PASS  shot heading never changes — drift 0.000° while the aim moved 83.1°
  FAIL  shot heading matches aim at rest — error 3.926° with a still cursor (fresh=true, age=0.117s)
  PASS  crosshair tracks the mouse — play: 0.99 px; title: 0.62 px
  PASS  audio mix and the OST track — sfx=0.8500000238418579 laser=0.7647058823529412 effective=0.6500
  PASS  the pause screen has three volume controls — before 90%/85%/80% → after 95%/85%/80%, stored={"music":0.9500000000000001,"sfx":0.85,"master":0.8}
  PASS  playfield is not black — {"litRatio":0.998,"info":"30 fps · frame 446 · post on"}
  PASS  no page errors
=== SUMMARY ===
12/13 checks passed
  ! shot heading matches aim at rest: error 3.926° with a still cursor (fresh=true, age=0.117s)
```

**Corrida 2 — 13/13:**
```
PASS  camera at CAMERA_DISTANCE = 60 — camZ=60.00 fov=42
PASS  whole 30-unit playfield is inside the frame — visible height=46.1 units
PASS  enemies face DOWN the screen — 3 live, mean nose-Y=-1.00, 100% down
PASS  nose tracks the pointer — worst error 3.8° across 7 targets
PASS  ship settles on the cursor — gap=2.92u after 0.6s in 2 polls
PASS  laser beam is drawn along the aim — beam=-48.9° aim=-48.9° (Δ0.00°)
PASS  shot heading never changes — drift 0.000° while the aim moved 158.0°
PASS  shot heading matches aim at rest — error 0.000° with a still cursor (fresh=true, age=0.067s)
PASS  crosshair tracks the mouse — play: 1.00 px; title: 0.62 px
PASS  audio mix and the OST track — sfx=0.8500000238418579 laser=0.7647058823529412 effective=0.6500
PASS  the pause screen has three volume controls — before 90%/85%/80% → after 95%/85%/80%, stored={"music":0.9500000000000001,"sfx":0.85,"master":0.8}
PASS  playfield is not black — {"litRatio":0.755,"info":"33 fps · frame 500 · post off"}
PASS  no page errors
TOTAL: 13/13
ERRORS: (ninguno)
```

El check nuevo mide exactamente lo que el brief anticipaba:
`stored={"music":0.9500000000000001,"sfx":0.85,"master":0.8}` — la cola IEEE-754 de
`0.9 + 0.05` que la corrección 2c del spec documenta.

### playtest sobre `http://localhost:4173/?capture=1`

```
node tools/playtest.mjs "http://localhost:4173/?capture=1" playtest-volumes-final
```
`playtest-volumes-final/report.json` → **ERRORS: 0, WARNINGS: 0**.

### aim-check sobre `file:///F:/AI/MM/void-hunter-3d/void-hunter-3d.html`

```
node tools/aim-check.mjs "file:///F:/AI/MM/void-hunter-3d/void-hunter-3d.html" aimcheck-volumes-single
```
```
PASS  camera at CAMERA_DISTANCE = 60 — camZ=60.00 fov=42
PASS  whole 30-unit playfield is inside the frame — visible height=46.1 units
PASS  enemies face DOWN the screen — 3 live, mean nose-Y=-1.00, 100% down
PASS  nose tracks the pointer — worst error 4.6° across 7 targets
PASS  ship settles on the cursor — gap=3.37u after 0.6s in 2 polls
PASS  laser beam is drawn along the aim — beam=-46.7° aim=-46.7° (Δ0.00°)
PASS  shot heading never changes — drift 0.000° while the aim moved 157.8°
PASS  shot heading matches aim at rest — error 0.000° with a still cursor (fresh=true, age=0.067s)
PASS  crosshair tracks the mouse — play: 1.00 px; title: 0.62 px
PASS  audio mix and the OST track — sfx=0.8500000238418579 laser=0.7647058823529412 effective=0.6500
PASS  the pause screen has three volume controls — before 90%/85%/80% → after 95%/85%/80%, stored={"music":0.9500000000000001,"sfx":0.85,"master":0.8}
PASS  playfield is not black — {"litRatio":0.999,"info":"30 fps · frame 507 · post on"}
PASS  no page errors
TOTAL: 13/13
ERRORS: 0
```

### HTML autocontenido

- `npm run single` → exit 0. HTML regenerado.
- `npm run verify` → exit 0:
  ```
  archivo      9293 KB
  <script>     1
  <style>      2
  <link>       1 (inline)
  externos     0

  OK — autocontenido
  ```

**Tamaño exacto en bytes del HTML nuevo: `9,515,819` bytes**
(`Get-Item 'void-hunter-3d.html'` → `Length = 9515819`, modificado 2026-10-25 21:38:40).

### Step 4 — la pantalla de pausa en la captura del playtest

`playtest-volumes-final/07-paused.png` revisado a ojo. La pantalla muestra, de arriba
abajo:

- `SYSTEM HOLD`
- `PAUSED`
- `SIMULATION SUSPENDED`
- **MÚSICA** `[−] 90% [+]`
- **EFECTOS** `[−] 85% [+]`
- **MASTER** `[−] 80% [+]`
- `ESC RESUME` / `R RESTART` / `Q QUIT TO TITLE`
- `PRESS ESC TO RESUME`

Las tres filas quedan **debajo de "SIMULATION SUSPENDED"**, cada una con su par de
botones y su porcentaje, y el bloque no tapa la pantalla de pausa. ✓

### Limpieza

- Preview server **cerrado**: se pararon los PID 28932 (npx) y 12608 (vite.js), y el
  puerto 4173 quedó libre (verificado por conexión TCP).
- Las carpetas de salida temporales (`aimcheck-volumes-final`, `aimcheck-volumes-rerun`,
  `aimcheck-volumes-single`, `playtest-volumes-final`) se movieron a
  `.superpowers/trash/_trash_<nombre>` — **no se borró ningún archivo**.
- No se creó ningún archivo nuevo salvo el reporte y la línea de `progress.log`.

## Assumptions

- **El check del brief va literal.** Se copió el bloque tal cual, sin reinterpretar
  condiciones ni tolerancias. El nombre del check es
  `the pause screen has three volume controls`.
- **La fila de la tabla del spec (2c) no existía.** Se aplicó la corrección al punto
  equivalente real (el punto 5 de la lista 6.1). Detalle arriba.
- **"Notas de implementación" es la sección del README**, no la del spec: el spec no
  tiene una sección con ese nombre; el README sí (línea 235) y el brief lo lista en
  el scope de `README.md` ("the controls section + one implementation note").
- **El `p` del brief pausa la partida.** El contexto de la task lo afirma ("esa pausa
  ahora funciona de verdad") y el playtest lo confirma: la captura `07-paused.png`
  sale con la pantalla de pausa real.
- La primera corrida de `aim-check` se corrió sobre `http://localhost:4173/?capture=1`
  con el preview en background, y el harness **agrega** `?capture=1` por su cuenta
  (`url.searchParams.set('capture', '1')`).

## Blockers / remaining risks

- **FLAKE PREEXISTENTE (no introducido por esta task).** El check
  `shot heading matches aim at rest` falló 1 de 3 corridas con `error 3.926°`
  (tolerancia `restErr < 1`), y pasó las otras dos con `error 0.000°`.
  - **No es una regresión de esta task:** ese check corre **antes** del bloque nuevo
    (líneas 389-394 vs. el bloque nuevo en 444-485), así que el código agregado no
    puede alterarlo.
  - **Es un modo de falla conocido del harness bajo render por software.** El brief de
    la task 7 del plan anterior lo documenta
    (`.superpowers/sdd/2026-10-24-ost-loop-volumes-crosshair/task-7-brief.md:357-361`):
    *"el `sleep(150)` del bucle de settle puede no alcanzar con el rasterizado por
    software"*; y todos los reportes previos registran `error 0.000°` de forma
    consistente (task-2, task-3 y el final-fix del plan anterior).
  - En la corrida fallida el detalle fue `age=0.117s` (contra `0.067s` en las
    limpias): la bala se leyó con el aim todavía girando un poco.
  - **No se ajustó ninguna tolerancia** — el brief prohíbe explícitamente tocar
    tolerancias para que un check pase, y el archivo `tools/aim-check.mjs` está fuera
    del alcance de este arreglo (el fix sería subir el presupuesto del bucle de
    `settle`, que es un cambio de otra task).
- **El spec no tiene la tabla de verificación que el brief describe.** La corrección
  2c se aplicó sobre el punto real que afirmaba `=== 0.95`. Si el revisor esperaba
  una tabla nueva en el spec, no está — no se inventó una tabla que el brief
  describía como "la" tabla existente.
- **Ningún riesgo abierto en el scope de la task.** El HTML autocontenido quedó
  regenerado y verificado, el README y el spec están al día, y `progress.log` tiene la
  línea de completamiento.
