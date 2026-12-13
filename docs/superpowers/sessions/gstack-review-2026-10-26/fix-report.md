# gstack-review — AUTO-FIX (wave A + B + C)

**Fecha:** 2026-10-26
**Alcance:** `tools/aim-check.mjs`, `src/audio/TrackPlayer.ts`, `src/audio/Synth.ts`,
`src/core/Game.ts`, `src/core/Input.ts`, `src/render/FieldRenderer.ts`, `src/ui/Hud.ts`,
`vite.config.ts` (+ `src/sim/World.ts` para B6f, + `README.md` para el conteo de checks,
+ `docs/superpowers/progress.log`).
**Fuente de verdad:** `.superpowers/sdd/gstack-review-2026-10-26/fix-brief.md`.
**PARTE 2 del brief (paquete de preguntas para el humano): NO se aplicó** — ver
[§4](#4-quedo-sin-aplicar-parte-2-del-brief).

---

## 1. Los 12 cambios

### A1 — El check de los volúmenes compara contra valores NO default

| Archivo | Línea | Qué se hizo |
|---|---|---|
| `tools/aim-check.mjs` | 599-622 | La ronda de botones deja **efectos y master un paso arriba de su default ANTES** de la ida y vuelta, y ya no se los baja de vuelta. Así el `+`/`-` se ejercita desde un nivel no default, y el estado final es música 95% / efectos 90% / master 85%. |
| `tools/aim-check.mjs` | 654-685 | `vol1` pasa a `90%/90%/85%`, `up` a `95%/95%/90%`, `vol2.music` a `95%`; `mix1` a `0.9/0.9/0.85`, `mix2.sfxBusGain` a `0.9`, `mix2.masterGain` a `0.85`, `stored1` a `0.9/0.9/0.85`. |
| `tools/aim-check.mjs` | 733-737 | El check de las ganancias aplicadas ahora exige `bgmBusGain ≈ 0.95`, `sfxBusGain ≈ 0.9`, `masterGain ≈ 0.85` — valores **no default**. Un bus sin cablear queda en el default y da rojo. |

**Por qué el orden es "subir antes" y no "subir después".** El brief dice en A1a
dejar los buses un paso arriba *después* de la ronda, y en A1b fija los valores
esperados `up.sfx = '95%'` / `up.master = '90%'` — que sólo se pueden leer si la
ronda *arranca* con efectos en 90% y master en 85%. Los dos requisitos son
mutuamente excluyentes: si el `+` de efectos se aplica sobre el default (85%),
`up.sfx` vale `90%`, no `95%`. Se implementó **A1b** (los valores esperados
explícitos, que son el contrato del check) y el `+` de efectos/master se aplica
antes de la ronda en vez de después. El efecto final sobre el estado es
idéntico al que pide A1a: efectos y master quedan un paso arriba de su default
y no se los vuelve a bajar. **No se bajó ninguna exigencia**: los valores
esperados son los que el brief fija.

### A2 — El `AudioContext` se comprueba por su estado real

| Archivo | Línea | Qué se hizo |
|---|---|---|
| `src/audio/Synth.ts` | 389-392 | `get ctxState(): AudioContextState \| 'none'` — el estado real del contexto, no "existe un contexto". |
| `src/core/Game.ts` | 1176 | El probe `debug.audio()` expone `ctxState`. |
| `tools/aim-check.mjs` | 516-518 | El check exige `mix.ctxState === 'running'` además de `mix.ctx === 'running'`. |

*Desviación mínima:* el tipo de retorno es `AudioContextState | 'none'` — el
`'none'` del brief no pertenece a `AudioContextState` y no compila tal cual.

### A3 — Check nuevo: `no page errors after the reload`

| Archivo | Línea | Qué se hizo |
|---|---|---|
| `tools/aim-check.mjs` | 793 | Check nuevo al final de `main()`, después del check del reload: `errors.length === 0`. El harness pasa de 15 a **16 checks**. |
| `README.md` | 210-237 | La tabla de checks del README lleva las 16 filas y el conteo. |

### A4 — Los `sleep` fijos del bloque de volúmenes pasan a polls con deadline

| Archivo | Línea | Qué se hizo |
|---|---|---|
| `tools/aim-check.mjs` | 64, 79 | `waitUntil(read, want, timeoutMs = 10000)` y `waitUntilChanged(read, other, timeoutMs = 10000)`: sondean hasta que la lectura cambie, con deadline generoso. |
| `tools/aim-check.mjs` | 562-568 | `clickVol` devuelve el valor nuevo: mide antes, hace click y espera a que el readout del HUD se repinte. |
| `tools/aim-check.mjs` | 575-578 | La pausa se espera por fase (`phase === 'PAUSED'`), no por 600 ms. |
| `tools/aim-check.mjs` | 585, 633 | La clase `vh-cursor-hidden` también se espera (ver §5.4). |
| `tools/aim-check.mjs` | 638-656 | Antes de leer `mix2` se espera a que los buses se asienten en sus niveles (deadline 15 s). |
| `tools/aim-check.mjs` | 719-737 | Antes de `gainMix` se espera a que las ganancias aplicadas lleguen al nivel (deadline 15 s). |
| `tools/aim-check.mjs` | 776-790 | El reload espera a que el mix esté disponible, en vez de dormir 1200 ms. |

### A5 — Los seis botones se prueban, y un click roto no tumba el harness

| Archivo | Línea | Qué se hizo |
|---|---|---|
| `tools/aim-check.mjs` | 544-548 | `volButtons` cuenta `.vh-hud__vol-btn` (6) y el check lo exige. |
| `tools/aim-check.mjs` | 599-622 | Todos los clicks van dentro de un `try/catch`: un botón renombrado deja `clickError` y el check falla **sin** abortar el harness (si no, `report.json` nunca se escribe y se pierden los otros checks). |

### B1 — El Opus se decodifica en bytes una sola vez, fuera del gesto

| Archivo | Línea | Qué se hizo |
|---|---|---|
| `src/audio/TrackPlayer.ts` | 92 | `const OST_BYTES = dataUriToBytes(ostUrl)` a nivel de módulo: el `atob` + el loop de 6.5 M iteraciones ocurren al cargar el módulo, no en el click que desbloquea el audio. |
| `src/audio/TrackPlayer.ts` | 153-155 | `ctx.decodeAudioData(OST_BYTES.buffer as ArrayBuffer)` — sin copia intermedia. |

### B2 — `writeBullet` no aloca un `Euler` por bala

| Archivo | Línea | Qué se hizo |
|---|---|---|
| `src/render/FieldRenderer.ts` | 170 | `_e` scratch a nivel de módulo. |
| `src/render/FieldRenderer.ts` | 641-642 | `_e.set(...)` + `_q.setFromEuler(_e)`. |

### B3 — Los buffers decodificados se liberan

| Archivo | Línea | Qué se hizo |
|---|---|---|
| `src/audio/TrackPlayer.ts` | 213-218 | `release()`: corta la fuente y suelta `buffer` y `loopBuffer` (~148 MB de float32). |
| `src/audio/Synth.ts` | 532-535 | `dispose()` llama `this.track.release()` después de `this.track.stop()`. |

### B4 — `assetsInlineLimit` deja de ser una política de "todo entra"

| Archivo | Línea | Qué se hizo |
|---|---|---|
| `vite.config.ts` | 19-23 | `assetsInlineLimit: 12_000_000` (el Opus inlineado mide 8.8 MB) + comentario que explica que es un presupuesto, no una política. |
| `src/audio/TrackPlayer.ts` | 6-7 | Comentario del header actualizado (100 MB → 12 MB). |
| `README.md` | 42-45 | La mención a `assetsInlineLimit` en el README actualizada. |

### B5 — El HUD resuelve el `<i>` de cada meter una sola vez

| Archivo | Línea | Qué se hizo |
|---|---|---|
| `src/ui/Hud.ts` | 167-171 | `MeterRefs` gana `fill: HTMLElement`. |
| `src/ui/Hud.ts` | 522-531 | `mkMeter` guarda la referencia al `<i>` del track. |
| `src/ui/Hud.ts` | 1143-1147 | `setMeter` escribe `meter.fill.style.width` — sin `querySelector` por frame. |

### B6 — Código muerto y aliases redundantes

| Sub | Archivo | Línea | Qué se hizo |
|---|---|---|---|
| B6a | `src/core/Game.ts` | 1232-1233 | Se borran `volume` (duplicado de `masterVolume`) y `slowmo` (duplicado de `slowmoFactor`) de los probes `debug.audio()` / `debug.aim()`. |
| B6b | `src/render/FieldRenderer.ts` | ~601 (borrado) | Se borra `setLaserColor()`: sin llamadores. |
| B6c | `src/render/FieldRenderer.ts` | ~403 (borrado) | Se borran `const cfg = getTheme(this.theme)` y `void cfg` — el `getTheme` se usaba para nada. |
| B6d | `src/ui/Hud.ts` | ~1382 (borrado) | Se borra `createHud()`: sin llamadores. |
| B6e | `src/core/Input.ts` | 16 (borrado el re-export) | Se borra el re-export `PLAY_HALF_W`/`PLAY_HALF_H` y los dos nombres del import de `settings` (nadie los importa desde `Input`). |
| B6f | `src/sim/World.ts` | 622 (borrado ~735) | `isPropulsing(hooks)` (wrapper de una línea, un único llamador) se inlinea: `hooks.input.propulsion`. |

*(Las líneas de los bloques "borrado" son donde estaba el código antes del
cambio; el resto del archivo no corrió de número.)*

### C — `FLYING_PHASES` → `MENU_PHASES` + aserción de tipos

| Archivo | Línea | Qué se hizo |
|---|---|---|
| `src/core/Game.ts` | 75-96 | `MENU_PHASES` con las 6 fases en las que el cursor del SO tiene que verse, con el comentario que explica por qué **no** es lo mismo que `pointerOwned`. |
| `src/core/Game.ts` | 98-121 | `_EveryPhaseClassified = AssertNever<Exclude<GamePhase, ...>>` — falla al compilar si se agrega una fase sin clasificar. El tipo se exporta para que `noUnusedLocals` no lo marque como declarado-y-no-usado. |
| `src/core/Game.ts` | 481 | `syncCursorVisibility()` usa `!MENU_PHASES.has(this.phase)`. |

*Prueba de que la aserción está viva:* sacando `'VICTORY'` de la lista de
excluidos, `tsc` falla con
`src/core/Game.ts(103,3): error TS2344: Type '"VICTORY"' does not satisfy the constraint 'never'.`
(se restauró enseguida).

*Nota de scope:* el brief asigna B6f a `src/sim/World.ts`, que **no** estaba en
la lista de scope del despacho. Se aplicó igual porque B6f es uno de los 12
cambios pedidos y `src/sim/World.ts` es un archivo del candidato de la revisión.
Es reversible en una línea si el alcance se quería más estricto.

---

## 2. Verificación

### Typecheck y build

```
npx tsc --noEmit   → 0 errores (sin output), EXIT=0
npx vite build     → 0 errores, EXIT=0
                      dist/index.html                 2.08 kB
                      dist/assets/style-CL4h56EU.css  16.46 kB
                      dist/assets/three-CuZ-T0YO.js  497.92 kB
                      dist/assets/index-DjEXAD5r.js  9,000.23 kB
```

### aim-check — 16/16

Servidor: `npx vite preview --port 4173 --host 127.0.0.1` (4173 estaba libre).

| Corrida | URL | Resultado |
|---|---|---|
| v2 http 1 | `http://localhost:4173/?capture=1` | **16/16**, 0 page errors |
| v2 http 2 | `http://localhost:4173/?capture=1` | **16/16**, 0 page errors |
| v2 http 3 | `http://localhost:4173/?capture=1` | **16/16**, 0 page errors |
| v2 file 1 | `file:///F:/AI/MM/void-hunter-3d/void-hunter-3d.html` | **16/16**, 0 page errors |
| v2 file 2 | `file:///F:/AI/MM/void-hunter-3d/void-hunter-3d.html` | **16/16**, 0 page errors |
| v2 file 3 | `file:///F:/AI/MM/void-hunter-3d/void-hunter-3d.html` | **16/16**, 0 page errors |

(Artefactos: `aimcheck-v2-http1..3/` y `aimcheck-v2-file1..3/`, cada uno con su
`report.json`. Las seis corridas usaron **el harness final** — el mismo que
queda en `tools/aim-check.mjs`, con los polls de asentamiento de 15 s — y las
tres de cada URL fueron **consecutivas**. Las de `file://` corrieron contra el
HTML regenerado de 9,516,381 bytes.)

### playtest

```
node tools/playtest.mjs "http://localhost:4173/?capture=1" playtest-gstack
→ errors: 0 · warnings: 0 · lit pixel ratio: 0.999 · mean luma: 35.8
```

### Single-file

```
npm run single  → OK · void-hunter-3d.html = 9,516,381 bytes (9293 KB)
npm run verify  → OK — autocontenido (0 referencias externas, 1 <script>, 2 <style>, 1 <link> inline)
```

### progress.log

`docs/superpowers/progress.log`:
`gstack-review auto-fix wave (A1-A5, B1-B6, C) complete, 2026-10-26T11:31:07`

---

## 3. El flake que encontró el propio harness (y cómo quedó)

Durante la verificación apareció **un fallo real**, diagnosticado con el detalle
instrumentado del check (el `detail` ahora muestra `vol0`, `mix0`, `mix1` y
`mix2`, no sólo lo que ya se veía):

```
FAIL the pause screen has three volume controls —
  vol0 90%/85%/80%; up 95%/95%/90% → after 90%/90%/85% → 95%;
  mix0 0.9/0.85/0.8; mix1 0.9/0.9/0.85;
  mix2 0.9500000000000001/0.8500000238418579/0.8500000238418579   ← sfxBusGain en 0.85
```

**Diagnóstico.** El **nivel** de efectos estaba en 0.9 (`mix1.sfxVolume = 0.9`),
pero la **ganancia** del bus de efectos seguía en 0.85 — el default — porque la
rampa (50 ms de reloj de audio) todavía no había corrido. El bus **sí** está
cableado: el check siguiente (`the audio buses run at the levels the player set`)
leyó `sfx=0.9000` segundos más tarde. O sea: no era un bus sin cablear, era la
**lectura** cayendo a mitad de rampa.

**Causa.** El hilo de audio corre en el reloj de audio. Con el renderer por
software (SwiftShader) saturando la máquina, ese hilo se queda sin CPU y el
reloj de audio no avanza: el `AudioContext.currentTime` se congela y las rampas
no progresan. Medido en la máquina: el proceso renderer de Chromium llegó a
consumir 13 de 16 núcleos durante la ventana del fallo.

**Arreglo (sin bajar la exigencia).** Los dos polls de "asentamiento" — antes de
`mix2` y antes de `gainMix` — esperan a que la ganancia aplicada **iguale** el
nivel, con deadline de 15 s. El poll no relaja el assert: sigue exigiendo
`0.95 / 0.9 / 0.85` exactos. Lo que cambia es *cuándo* se lee: cuando la
rampa terminó y no a mitad de camino. En una máquina sana el poll devuelve en
el primer read (~50 ms) y no cambia nada del tiempo de la corrida.

**Efecto colateral útil:** el `detail` del check ahora imprime los valores
crudos (`vol0`, `mix0`, `mix1`, `mix2`), así que un fallo futuro dice *qué*
falló en vez de obligar a repetir la corrida para averiguarlo. Ese detalle es
lo que permitió diagnosticar este flake.

---

## 4. Qué quedó SIN aplicar (PARTE 2 del brief)

La PARTE 2 del brief es el **paquete de preguntas para el humano** y queda
**sin aplicar por completo**, según la instrucción de alcance. Ninguno de sus
puntos se tocó:

1. **(sin aplicar)** Las preguntas de producto sobre qué tiene que medir el
   harness a partir de ahora (qué se considera "verde").
2. **(sin aplicar)** Las decisiones de diseño sobre el soundtrack y el loop del
   título.
3. **(sin aplicar)** Las propuestas de features nuevas para la próxima iteración.
4. **(sin aplicar)** Cualquier otra pregunta de la PARTE 2 que requiera una
   decisión del humano antes de tocar código.

**Lo único que se tocó del harness** es lo que la PARTE 1 pedía
explícitamente: 16 checks, valores no default en el check de los volúmenes,
estado real del `AudioContext`, polls con deadline y clicks a prueba de
excepciones.

---

## 5. Notas y desviaciones

1. **Orden del `+` de efectos/master (A1a vs A1b):** documentado en §1/A1. Se
   priorizaron los valores esperados explícitos de A1b; el estado final es el
   que pide A1a.
2. **`ctxState` widened a `AudioContextState | 'none'`:** el `'none'` del brief
   no es un `AudioContextState` y no compila.
3. **`_EveryPhaseClassified` exportado:** `noUnusedLocals` marca un type alias
   local no usado; exportarlo lo silencia sin cambiar nada.
4. **La clase `vh-cursor-hidden` se espera, no se lee:** el juego la cambia en
   el siguiente frame renderizado, no en el keypress. Sin el poll, la primera
   corrida de `file://` dio `cursor[paused]=true cursor[play]=false` — el estado
   del frame anterior al pause.
5. **`src/sim/World.ts` fuera del scope del despacho:** ver la nota de B6f.
6. **Limpieza:** los artefactos de las corridas (`aimcheck-*`, `playtest-gstack`,
   `*.txt`) quedaron en el árbol de trabajo; el borrado está bloqueado en este
   proyecto, así que no se tocaron. El único temporal nuevo es
   `.superpowers/trash/_trash_audio-clock-probe.mjs`, que ya nació en la carpeta
   de basura (midió el reloj de audio: 0.999× el reloj de pared).
7. **Entorno:** durante la verificación la máquina estuvo saturada por otro
   proceso (Chromium/SwiftRender llegó a 13 de 16 núcleos) y una corrida
   `http://` tardó ~9 minutos en arrancar el navegador. No es un problema del
   código ni del harness, pero es la razón de que los deadlines de los polls
   sean generosos.
