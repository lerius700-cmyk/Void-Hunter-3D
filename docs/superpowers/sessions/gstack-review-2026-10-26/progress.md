> **Movido el 2026-10-26** desde `.superpowers/sdd/gstack-review-2026-10-26/` (esa carpeta era scratch y estaba gitignoreada; ahora el historial es durable).

# SDD ledger — revisión gstack (2026-10-26)

**Alcance:** la revisión pre-landing de los dos planes ejecutados
(OST/volúmenes) sobre el repo `F:\AI\MM\void-hunter-3d`.
**Checklist:** `C:\Users\Lerius\gstack\review\checklist.md` (2 pasadas) + los
especialistas `testing`, `maintainability`, `performance`, `simplification`, `security`.
**Adaptación:** el proyecto NO tiene repo git → el "diff" es el conjunto de archivos de
los dos planes, reconstruido desde los ledgers (`candidate.md` en esta carpeta).

---

# Revisión

**Veredicto:** el **producto cumple el contrato**; lo que no cumplía era el **spec de
verificación** y un par de problemas de performance y de código muerto.

## Hallazgos críticos

| # | Hallazgo | Dónde |
|---|---|---|
| 1 | El decode del OST rompe el hilo **dentro del gesto** del jugador: `dataUriToBytes()` corre antes de su primer `await`, en el `pointerdown`/`keydown` que desbloquea el audio (~28 MB de trabajo en el hilo principal). | `TrackPlayer.ts` |
| 2 | `new THREE.Euler()` por bala y por frame (hasta 700 objetos/frame). | `FieldRenderer.ts` |
| 3 | El check de las ganancias comparaba contra los **defaults** → un bus sin cablear pasaba en verde. | `aim-check.mjs` |
| 4 | El check del reload sólo ejercitaba el volumen de la música. | `aim-check.mjs` |
| 5 | `ctx: synth.ready` no lee `ctx.state` → un contexto suspendido|reporta "running". | `Synth.ts` |
| 6 | El check `no page errors` corría **antes** del reload → las excepciones del reload nunca se assertaban. | `aim-check.mjs` |
| 7 | **El dash con Shift nunca disparaba** (bug pre-existente): `shiftDownAt` arranca en `-1` y el guard es `!this.shiftDownAt`, que con `-1` es `false` → la marca de tiempo nunca se guardaba. | `Input.ts` |

## Hallazgos medios

- Los `sleep()` fijos del bloque nuevo (el resto del harness **pola**).
- El click del harness puede **lanzar** y abortar `main()` → se pierde `report.json`.
- El `GainNode` del bus de efectos nunca se liberaba: **148 MB** vivos tras `dispose()`.
- `assetsInlineLimit: 100 MB` es una política, no un presupuesto.
- `setMeter` re-consulta el DOM en cada frame.
- `pointerOwned` y `MENU_PHASES`: dos conjuntos de fases con reglas distintas.
- Los `aria-label` en español con etiquetas del HUD en inglés; el `Input` previene
  `' '` y `'Tab'` → el spec prometía Tab/Enter/Space.
- **`window.voidHunter.debug` siempre expuesto** en el artefacto del jugador.
- El crosshair con `'#ff3b3b'` hardcodeado, fuera de la paleta.

## Código muerto detectado

`debug.aim().slowmo` (alias), `debug.audio().volume` (duplicado), `setLaserColor()`,
`void cfg` en `syncBoss()`, el factory `createHud()`, el re-export de `Input` y
`isPropulsing()`.

---

# Fix wave final — 12 cambios AUTO-FIX (aplicada)

**Status: complete**

La wave aplicó los 12 AUTO-FIX: el harness dejó de medir cosas que no medía, el decode
dejó de romper el hilo en el click, y se limpiaron las asignaciones por frame y el código
muerto.

**Evidencia:** aim-check **16/16 × 3 corridas seguidas** de `http://` y **16/16** en
`file://`; playtest **0/0**; `npm run verify` OK; HTML de 9 516 381 bytes.

**Un flake real que la wave encontró y arregló:** la lectura de las ganancias caía a
mitad de la rampa (con SwiftShader saturando la máquina, el hilo de audio se congela y
el reloj de audio no avanza). El assert no bajó: cambió **cuándo** se lee (dos polls de
asentamiento con deadline), no **qué** se exige ✓.

---

# PARTE 2 — las 4 decisiones que aprobó el usuario (aplicada)

**Status: complete**

| Decisión | Aplicado |
|---|---|
| El dash con Shift | `Input.ts:68` — el guard era `!this.shiftDownAt` (con el sentinel `-1` eso es `false` → la marca de tiempo nunca se guardaba → el dash y la propulsion **nunca** disparaban). Verificado con una sonda efímera: **tap → 30,00 u/s** (tope del dash) y **hold → 20,63 u/s** (tope de la propulsion), ambos imposibles con el bug. |
| Los 4 checks nuevos | `the aim snaps instead of easing` · `a corrupt persisted mix falls back to the defaults` · `losing focus or leaving the window ends pointer control` · `the pointer clamps to the canvas edge` → el harness pasó de **16 a 20 checks**. |
| Gatear el hook de debug | `main.ts:58` — `window.voidHunter` sólo se expone con `?capture=1`. El HTML que el jugador abre con doble clic ya no lleva la sonda ✓. |
| El color del crosshair | `Crosshair.ts:61` — usa `PALETTE.r` (el rojo de peligro de la paleta del juego) en vez de un `'#ff3b3b'` hardcodeado. **Sigue siendo rojo** ✓ (lo pidió el usuario) y ahora sale del mismo lugar que el resto de los colores. |

**Evidencia:** aim-check **20/20 × 3 corridas seguidas** de `http://` y **20/20** en
`file://?capture=1`; playtest **0/0**; `npm run verify` OK; HTML de **9 516 698 bytes**.

## Desviaciones y notas

- **El check del snap se implementó con el residual, no literal.** La comparación
  "primer valor que toma el aim ≠ valor final" **no discrimina el suavizado**: el
  objetivo del aim viaja con la cámara (medido: 1,43° de deriva contra el piso de 0,5°
  → fallaba siempre, aunque el aim haga snap puro). La versión que quedó mide el
  **residual contra la dirección del puntero** en el primer frame en que el aim se mueve
  → **0,03°** con snap, y con el suavizado viejo sería de decenas de grados ✓ (el mismo
  nombre y el mismo propósito).
- **El check de píxeles prueba la textura, no la pantalla.** El proyecto no tiene
  decodificador de PNG y la canvas WebGL no conserva el drawing buffer → una textura
  en blanco pasaría el check. Lo que sí se verifica: la textura tiene contenido
  (`painted > 200` px opacos ✓) y el reticle está en pantalla. Que sea **rojo** lo
  garantiza el código (`PALETTE.r`), no el automatismo.
- **Ningún check del harness cubre el Shift.** El dash se verificó aparte, con una
  sonda efímera por stdin (sin archivos nuevos). Si querés que quede protegido, es un
  check nuevo → es una decisión, no un AUTO-FIX.
- **Los documentos históricos** (`docs/superpowers/plans|specs/*.md` de las waves
  anteriores) siguen mostrando invocaciones `file://` sin `?capture=1`. Están fuera de
  los archivos autorizados de la wave → quedan anotados como riesgo (son documentos
  históricos, no instrucciones de ejecución).

## Deuda declarada (decidido no tocar)

- **El layout de los popups del HUD** (escribe `style.top` por frame) → sin cobertura
  automática: un cambio ahí se rompe sin que nadie lo note.
- **El `hideRest` de las balas** (escribe 1100 matrices por frame) → ídem.
- **El sink de `innerHTML` en `main.ts:15`** (`fatal()` interpola `msg` sin escapar;
  `detail` sí se escapa) → **pre-existente y no alcanzable**: los tres call sites pasan
  literales. Se endurece si algún día `fatal()` recibe texto de fuera.
- **`MENU_PHASES` vs `pointerOwned`**: son dos conjuntos de fases con reglas distintas a
  propósito (el primero responde "¿el cursor del SO tiene que verse?", el segundo
  "¿el mundo está vivo?"). La diferencia quedó escrita en los comentarios ✓.

---

# Estado final

**Status: COMPLETO**

- gstack-review: 2 pasadas del checklist + 5 especialistas (testing, maintainability,
  performance, simplification, security) → 12 AUTO-FIX + 4 decisiones del usuario.
- 20 checks del harness, verdes en 3 corridas de `http://` y en `file://`.
- El dash volvió a funcionar (estaba muerto desde antes de todo este trabajo).
- La sonda de debug ya no viaja en el artefacto que abre el jugador.
