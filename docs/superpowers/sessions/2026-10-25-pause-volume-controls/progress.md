> **Movido el 2026-10-26** desde `.superpowers/sdd/2026-10-25-pause-volume-controls/` (esa carpeta era scratch y estaba gitignoreada; ahora el historial es durable).

# SDD ledger — plan: F:\AI\MM\void-hunter-3d\docs\superpowers\plans\2026-10-25-pause-volume-controls.md

> No hay repo git en este proyecto: los "commits" son líneas en `docs/superpowers/progress.log`.
> El detalle de QUÉ cambió está en el reporte de cada task.

Workspace: `F:\AI\MM\void-hunter-3d\.superpowers\sdd\2026-10-25-pause-volume-controls\`
Contexto compartido: `brief-00-common.md`
Spec: `docs/superpowers/specs/2026-10-25-pause-volume-controls-design.md`

## Pre-flight scan (controller, antes de Task 1)

El plan se escribió contra el código real y se verificó punto por punto:

- `Synth.ts` ya tiene `setVolume()` (el master) y `applyMasterGain()` ✓ → el master
  existe, sólo falta exponerlo como default del control.
- `BGM_BUS_GAIN` se usa en **4** ramp targets (`Synth.ts:760, 772, 848, 862`) ✓ → los
  cuatro tienen que pasar a `this.musicVolume`.
- `SFX_BUS_GAIN` se usa en 2 sitios (el grafo y el getter `sfxBusGain`) ✓.
- `LASER_GAIN_SCALE = 0.65 / SFX_BUS_GAIN` → con el slider de efectos, si se calculara
  contra el valor vivo el laser se atenuaría dos veces. El plan lo congela contra
  `DEFAULT_SFX_VOLUME` ✓.
- El HUD tiene `mkPause`, `mkHints`, `mkPrompt` y `setScreenInfo` ✓ → el bloque de
  volúmenes va entre el lede y los hints.
- `HudActions` vive en `src/ui/hudTypes.ts` (no en `Hud.ts`) ✓ → el tipo `VolumeKey`
  va ahí.
- Las pantallas del HUD se ocultan con `display: none` → los botones ocultos no roban
  el foco ✓.
- El aim-check tiene 12 checks; el nuevo lleva la cuenta a **13** ✓.

**Un punto de diseño que se decidió sin preguntar** (y que conviene revisar): los tres
controles son **multiplicadores absolutos de su bus** y sus defaults son el mix actual
(90 / 85 / 80). Es lo que hace que "abrir el juego no cambie una sola cosa".

---

## Task 1: Los tres niveles de volumen en el Synth

**Status: complete** (review clean, sin fix round)

- Archivos tocados: `src/audio/Synth.ts` y `src/core/Game.ts` (sólo el probe).
- Revisión de task: **APROBADO** (spec y calidad), 0 hallazgos Críticos ni Importantes.
- **Mix por default bit-idéntico**, verificado por el revisor: master 0.8, bus de efectos
  0.85, bus de música 0.9 (los 4 ramp targets apuntan al valor vivo), laser con el
  mismo `LASER_GAIN_SCALE` (0.7647058823529412) → efectivo 0.65. **Abrir el juego no
  cambia una sola cosa.**
- Cero referencias vivas a `BGM_BUS_GAIN` / `SFX_BUS_GAIN` / `DEFAULT_VOLUME` ✓.
- Evidencia: `task-1-report.md`, aim-check 12/12, probe con 0.9 / 0.85 / 0.8.

### Task 1: desviación del plan (aceptada) — campos privados renombrados

El brief pedía `private musicVolume` **y** `get musicVolume()` en la misma clase: es un
identificador duplicado (TS2300) y no compila. El implementador renombró los backing
fields a `musicLevel` / `sfxLevel` (`Synth.ts:295-296`) y dejó la API pública exactamente
como la pide el bloque "Produces" ✓. La Task 2 y la Task 3 no se ven afectadas (usan la
API pública).

### Task 1: minor (deferred) — un NaN silenciaría el juego

`Synth.ts:101-104`: `clamp` con un valor no finito devuelve `min` → 0. Un `NaN` en
`setMusicVolume` dejaría la música y los efectos en 0 (silencio total) en vez de
ignorarse. No hay camino desde la UI (los pasos son ±0,05) ni desde el
`localStorage` (un `NaN` serializa a `null` y el loader lo ignora). Fix de una línea:
`if (!Number.isFinite(v)) return;` en los dos setters.

### Task 1: minor (deferred) — la constante renombrada quedó citada en la doc

`README.md:303` y `Game.ts:1052` siguen citando `SFX_BUS_GAIN`, una constante que ya no
existe. **Se corrige en la Task 4**, que ya edita el README.

### Task 1: minor (deferred) — el harness no medía el bus de música

El check de audio medía `sfxBusGain` y `laserEffectiveGain`, pero no el 0.9 del bus
musical (el revisor lo verificó por lectura). **Queda cubierto por el check nuevo de la
Task 4**, que sí compara `mixBefore.musicVolume === 0.9`.

---

## Task 2: Las filas de volumen en la pantalla de pausa

**Status: complete** (review clean, sin fix round)

- Archivos tocados: `src/ui/hudTypes.ts`, `src/ui/Hud.ts`, `src/ui/hud.css`.
- Revisión de task: **PASS** — spec APROBADO (1 desviación verificada), calidad APROBADO.
  0 hallazgos Críticos ni Importantes.
- Evidencia: `task-2-report.md`, aim-check 12/12, verificación DOM en vivo (las 3 filas
  renderizan con 90% / 85% / 80%, grid de 4 columnas, valores en `--gold`).

### Task 2: desviación del plan (aceptada) — `pointer-events: auto` en los botones

El brief no lo pedía y **hacía falta**: el root del HUD tiene `pointer-events: none`
(`hud.css:45`) y los elementos interactivos se re-suscriben explícitamente (los toggles
del título lo hacen en `.vh-hud__toggle`). Sin esa línea los botones **se renderizaban
pero los clicks no llegaban** (Playwright: "`<canvas>` intercepts pointer events"). El
implementante la agregó (`hud.css:678`) y el revisor la confirmó como **corrección
necesaria de un defecto del plan**, no un cambio de alcance: replica el precedente de
los toggles y `.vh-hud__vols` / `.vh-hud__vol` deben seguir en `none` para no tragar
clicks.

**Ojo para el futuro:** el CSS del plan/spec no tiene esa línea. Si alguien rearma el
plan desde cero, tiene que volver a ponerla.

### Task 2: minor (deferred) — `setVolumes` no clampea el porcentaje

`Hud.ts:497`: `Math.round(v[key] * 100)` sin clampear → un 1.5 daría "150%" y un −0.2
"-20%". El archivo ya tiene un helper `pct()` (`:257-259`) que sí clampea: usar
`pct(v[key])`. TS impide un `undefined` (las claves son requeridas), así que es
defensa, no bug. **Va en la fix wave final.**

### Task 2: minor (deferred) — el bloque de volúmenes no está en el media query

`hud.css:600-603`: el media query `max-height: 420px` oculta el lede pero no el bloque
de volúmenes, y la pantalla de pausa ganó ~3 filas de alto. No se ejercitó con una
ventana corta. **Va en la fix wave final** (verificar + regla si hace falta).

### Task 2: minor (deferred) — accesibilidad de las filas

El `<b>` con el porcentaje no está asociado a los botones (`role="group"` / `aria-live`):
un lector de pantalla oye "Bajar MÚSICA" y "90%" sueltos. Y los `aria-label` están en
español mientras las etiquetas ("MÚSICA", "MASTER") son del estilo del HUD. Ambos
literales vienen del brief.

### Task 2: minor (deferred) — refs desfasadas en el reporte

`task-2-report.md` cita líneas corridas, y afirma que `Game.ts` no se tocó (ya lo
tocó la Task 3, que corrió después).

---

## Task 3: Cableado y persistencia

**Status: complete** (review clean, sin fix round)

- Archivo tocado: `src/core/Game.ts`.
- Revisión de task: **APROBADO** (spec y calidad), 0 hallazgos Críticos ni Importantes.
- Verificado por el revisor: `loadVolumes()` corre **antes** de que exista el grafo de
  audio → el bus de efectos nace con el valor restaurado, no con el default ✓; los
  clamps 0..1 están en los setters ✓; los dos `try/catch` cubren `localStorage` y
  `JSON.parse` ✓; la clave `vh3d.volumes` no choca con `vh3d.bestScore` ✓; `pause()`
  sigue siendo idempotente (el guard va antes del repintado) ✓.
- Evidencia: `task-3-report.md`, cadena de volumen 19/19 en el script propio,
  aim-check 12/12.

### Task 3: minor (deferred) — el float del localStorage

El valor guardado es `0.9500000000000001` (IEEE-754: `0.9 + 0.05`), no `0.95`. El
revisor lo verificó como **cosmético tolerable**: la deriva está acotada por el clamp a
[0,1] (~2e-15 tras 20 clicks) y es 12 órdenes de magnitud por debajo del umbral del
`Math.round`. La igualdad estricta del spec se corrige en la Task 4 (2c).

### Task 3: minor (deferred) — `adjustVolume` no valida la fase

`Game.ts:979`: las filas sólo existen en la pantalla de pausa, así que es inofensivo,
pero un guard `phase === 'PAUSED'` sería más defensivo.

### Task 3: minor (deferred) — refs desfasadas en el reporte

`task-3-report.md` cita `Game.ts:65-69 / 211 / 251`; los reales son 70-74 / 216 / 256.

---

## Task 4: Check del harness, README y verificación final

**Status: complete** (review clean en spec; 3 Importantes de cobertura van a la fix wave)

- Archivos tocados: `tools/aim-check.mjs`, `README.md`, el spec, y el HTML regenerado.
- Revisión de task: spec APROBADO, calidad APROBADO, **PASS** — pero con 3 hallazgos
  **Importantes** sobre la COBERTURA del check nuevo (salieron del brief, que acá copié
  mal).
- Evidencia: aim-check **13/13** en `http://` y en `file://`; playtest **0 errores /
  0 warnings**; `npm run verify` OK; HTML de **9 515 819 bytes**; la pausa verificada
  visualmente en `07-paused.png` (MÚSICA 90% / EFECTOS 85% / MASTER 80%).

### Task 4: Importante 1 — el botón `−` nunca se clickea

`tools/aim-check.mjs:458`: el harness queda **verde si el `−` está roto o ausente**. El
spec (§6.1, punto 6) sí lo pedía: el brief no lo(copy) y el implementante siguió el
brief. Fix: click en `[data-dir="-1"]` y assert DOM 90% + probe 0.9 + storage 0.9.

### Task 4: Importante 2 — sólo 1 de los 6 botones está cubierto

`tools/aim-check.mjs:469-482`: EFECTOS y MASTER nunca se clickean y `sfxVolume` /
`masterVolume` nunca se comparan (el spec dice "los tres"). Fix: extender el check a las
otras dos filas.

### Task 4: Importante 3 — nada asserta que el juego haya vuelto a correr

`tools/aim-check.mjs:484`: el check reanuda con `p` pero no verifica nada: el
`playfield is not black` lee píxeles del canvas (el overlay es DOM, no lo tapa) y el
`no page errors` no lo ve → **13/13 con el juego congelado en pausa**. Fix: una línea
assertando `phase === 'PLAYING'`.

### Task 4: flake pre-existente — `shot heading matches aim at rest`

Falló **1 de 3** corridas con 3.926° (tolerancia 1°) y pasó las otras con 0.000°. Corre
**antes** del bloque nuevo, así que no es regresión de esta feature: es el modo de falla
ya documentado en el brief de la Task 7 del plan anterior (el `sleep(150)` del bucle de
settle no alcanza con rasterizado por software). La revisión de la Task 4 recomienda
**arreglarlo en el bucle de settle** (exigir 2-3 muestras estables), **no** subiendo la
tolerancia — que está bien calibrada.

### Task 4: minor (deferred) — el nombre del check está desalineado

El spec (§6.1) llama al check `volume controls on the pause screen` y el harness lo
llama `the pause screen has three volume controls`.

### Task 4: minor (deferred) — la tabla de checks del README no tiene la fila nueva

`README.md:210-220`: la tabla de checks de la sección "Verificación" no incluye el check
de los volúmenes.

---

## Revisión final de rama

**Status: fix wave round 2 en curso**

**Veredicto del revisor: HAY QUE ARREGLAR COSAS.** El **producto cumple el contrato**
(las tres cosas APROBADAS, con el mix verificado bit a bit contra el baseline del plan
anterior: `DEFAULT_VOLUME=0.8`, `BGM_BUS_GAIN=0.9`, `SFX_BUS_GAIN=0.85`, laser
`0.65/0.85`). Lo que no cumplía era **el propio spec de verificación** (§6.1 puntos 6 y 7
sin implementar) y la cobertura del harness.

**Defectos nuevos que encontró:**

- **N1 (Importante)** — el harness no veía la ganancia **aplicada** del bus de música ni
  del master: sólo los niveles y la ganancia del bus de efectos. El contrato "abrir el
  juego no cambia nada" quedaba verificado a nivel de variable, no de lo que llega a los
  altavoces.
- **N2 (Importante)** — el check no assertaba ni la pausa ni el reanudado: un reanudar
  roto dejaba la partida congelada y el check de "playfield is not black" pasaba igual
  (el overlay es DOM, no tapa el canvas) → **falso verde**.
- **N3/N4/N5/N6 (Menores)** — el comentario del harness prometía cobertura de reload que
  no tenía; el spec prometía Tab/Enter/Space que el `Input` previene; el HUD hardcodeaba
  los defaults por tercera vez y **sombreaba el helper `pct()`**; el `page.click()`
  fallaría por excepción y no como FAIL legible.

### El flake: la causa raíz NO era el `sleep`  (IMPORTANTE)

`shot heading matches aim at rest` fallaba 1 de 3 corridas con 3,926° (tolerancia 1°).
La hipótesis del brief ("subir el presupuesto del settle") era **incorrecta**: la fila
hermana de esa misma corrida decía `settled=true`, o sea que el bucle **sí** convergió.

La causa real: el ángulo "estable" que el bucle busca **no es reposo**, es el aim
**retenido por el deadzone** (`PLAYER_AIM_DEADZONE`, 0.875 u). Con el cursor sobre la
nave el aim se congela y da 0,000° exacto — la mitad de las corridas pasaba trivialmente.
Cuando la nave sale del deadzone (la cámara se mueve y el punto del cursor se desplaza),
el aim salta de golpe: ese es el 3,926°.

**El fix:** exigir la **precondición física** (nave quieta, sin hitstop, sin slow-mo) y
comparar el rumbo de la bala contra el aim muestreado **justo antes del disparo** (117 ms
después el aim ya puede haber saltado). **Ninguna tolerancia se tocó.**

---

## Fix wave final (11 cambios) — aplicada, re-revisión 11/11

- `tools/aim-check.mjs`: los **seis** botones clickeados con el valor intermedio
  assertado; las fases `PAUSED`/`PLAYING` assertadas; la ganancia aplicada de los tres
  buses; el reload; y el settle con precondición física.
- `src/audio/Synth.ts`: `bgmBusGain` y `masterGain`; guard de valores no finitos.
- `src/core/Game.ts`: el probe expone las dos ganancias; el `Game` pinta los volúmenes
  reales al crear el HUD.
- `src/ui/Hud.ts`: `setVolumes` usa `pct()`; el loop ya no sombrea `pct`.
- `src/ui/hud.css`: el bloque de volúmenes en el media query de ventana baja.
- `README.md` + spec: las filas nuevas, el nombre del check, y el claim de accesibilidad
  corregido.
- **Evidencia:** aim-check **15/15 en tres corridas seguidas** de `http://` y **15/15**
  contra `file://`; playtest **0 errores / 0 warnings**; `npm run verify` OK; HTML de
  **9 516 331 bytes**; la pausa entra entera a 1280×400.

### Desviaciones de la wave (aceptadas con fundamento)

1. **FW4b** — el guard `before.shotDeg !== null` del brief era insatisfacible (no hay
   bala propia en vuelo en la lectura previa) → el implementante lo cambió por un guard
   sobre `aimX`/`aimY`, que es lo que la comparación usa.
2. **FW4a** — `hitstop === 0` era insatisfacible: el `World` descuenta el hitstop
   **pasando el cero** y nunca lo restaura (queda en `-0.00167`) → se usa `hitstop <= 0`
   ("no hay freeze activo"), que es la precondición física real.
3. **FW2c** — el `0.9` hardcodeado para `bgmBusGain` era insatisfacible (FW1 deja la
   música en 95%) → la ganancia se compara contra **el nivel que el jugador dejó**, y
   `0.85` / `0.8` siguen como literales.

---

## Fix wave round 2 (4 cambios) — aplicada, re-revisión 4/4

- **R1** — el `@media (max-height: 420px)` movido al **final** de `hud.css` → dejó de ser
  CSS inerte. Evidencia: a 1280×400 las filas pasaron de **11,3 px a 8,7 px** (la regla
  `padding: 0.2cqw 1cqw` del media query aplicándose por primera vez) y las tres filas,
  los hints y el prompt siguen entrando enteros.
- **R2** — el harness asserta el valor **intermedio** de cada fila: `up 95%/90%/85%`. Con
  un par de botones muerto en sfx o master, el check ahora cae.
- **R3** — el check del reload marca la página (`__vhReloadMarker`) y asserta que el
  marcador desapareció: un reload que no ocurre deja el check en rojo.
- **R4** — el spec §6.1 reescrito (describe el harness real) y §8 con `12 → 15`.
- Re-revisión: **TODOS RESUELTOS (4/4)**, sin roturas nuevas.
- Evidencia final: aim-check **15/15 en CUATRO corridas seguidas** (3 × `http://` + 1 ×
  `file://`), todas con el detalle
  `paused=PAUSED resumed=PLAYING; up 95%/90%/85% → after 90%/85%/80% → 95%`;
  playtest 0/0; `npm run verify` OK; **HTML 9 516 331 bytes**.

### Fix wave round 2: minor (deferred)

`design.md:223-224` y `README.md:220` dicen "con el mix por defecto, 0.9/0.85/0.8" justo
después de describir el punto del harness donde la música ya está en 0.95. No es falso
(el harness asserta 0.9/0.85/0.8 en la primera lectura), pero la prosa puede leerse
peor. Sólo wording.

---

### Fix del cursor en la pausa (2026-10-26)

**Pedido del usuario:** "cuando se oprima esc para poner la pantalla de pausa... en la
pantalla de pausa debe verse el mouse, para poder cambiar los valores del volumen".

**Causa:** `syncCursorVisibility()` ocultaba el cursor del SO siempre que el puntero
estaba activo — **incluida la pausa**, que es donde están los botones `−`/`+`. Sin
cursor no se puede apuntar a nada.

**Fix:** el cursor se oculta **sólo mientras se vuela** (`FLYING_PHASES`: PLAYING,
BOSS_INTRO, BOSS_FIGHT, BOSS_DEATH, LEVEL_CLEAR, PLAYER_DEATH). En la pausa, el título,
el briefing y los resultados vuelve ✓ — y ahí también hay cosas que clickear (los
toggles SOUND / POST-FX del título).

- `src/core/Game.ts` — la constante `FLYING_PHASES` + la condición de
  `syncCursorVisibility()`. El bloque del crosshair en `render()` **no se tocó**: la mira
  3D sigue en todas las fases (en la pausa queda detrás del overlay, que es 92-96%
  opaco).
- `tools/aim-check.mjs` — el check de los volúmenes ahora lee la clase
  `vh-cursor-hidden` en los dos momentos y asserta `cursor[paused]=false` y
  `cursor[play]=true`.
- `README.md` — la tabla de Controles y la nota de la mira dicen "mientras se vuela".

**Evidencia:** aim-check **15/15** en `http://` y en `file://`, con el detalle
`paused=PAUSED resumed=PLAYING cursor[paused]=false cursor[play]=true`; estilo computado
en pausa `{bodyHidden:false, bodyCursor:"auto", btnCursor:"pointer", btnVisible:true}` y
jugando `{bodyHidden:true, bodyCursor:"none"}`; playtest 0/0; HTML de **9 516 443 bytes**.

**Nota:** `Input.pointer.active` sólo pasa a `true` con un `pointermove` real sobre el
canvas, así que un probe que no mueva el mouse lee `bodyHidden:false` aun volando. El
harness mueve el mouse ✓, por eso el assert es estable.

---

## Estado final del plan

**Status: COMPLETO**

- 4 tasks + revisión final de rama + fix wave (11 cambios) + fix wave round 2 (4 cambios)
  + una re-revisión por cada round.
- Todas las revisiones: spec APROBADO, calidad APROBADO, sin hallazgos Críticos ni
  Importantes abiertos.
- El flake del harness que venía del plan anterior quedó **cerrado** (4 corridas limpias
  seguidas) y con la causa raíz documentada: el ángulo "estable" no es reposo, es el
  deadzone reteniendo el aim.
- Evidencia final: aim-check **15/15** (3 × `http://` + 1 × `file://`), playtest **0/0**,
  `void-hunter-3d.html` de **9 516 331 bytes**, autocontenido.
- El workspace **se conserva** (a diferencia de lo que haría el skill): este proyecto no
  tiene repo git, así que el ledger y los reportes por task son **el único registro** de
  qué se decidió y por qué.

### Deuda declarada (no bloquea, pre-existente o fuera de scope)

- `shot heading never changes` puede dar `drift n/a` si la bala muere contra un enemigo
  entre las dos lecturas → produce **rojo**, no verde falso. No se reprodujo en las
  últimas 4 corridas.
- El `hitstop` del `World` se descuenta **pasando el cero** y nunca se restaura (queda en
  `-0.00167`): pre-existente, y la única razón por la que el settle tiene que usar
  `hitstop <= 0` en vez de `=== 0`.
- Los `aria-label` de los botones están en español mientras las etiquetas ("MÚSICA",
  "MASTER") son del estilo del HUD.
- El `Input` previene `' '` y `'Tab'` en la ventana: los botones no son alcanzables con
  el teclado (el spec ya no lo promete).
