> **Movido el 2026-10-26** desde `.superpowers/sdd/2026-10-24-ost-loop-volumes-crosshair/` (esa carpeta era scratch y estaba gitignoreada; ahora el historial es durable).

# SDD ledger — plan: F:\AI\MM\void-hunter-3d\docs\superpowers\plans\2026-10-24-ost-loop-volumes-crosshair.md

> No hay repo git en este proyecto: los hashes de commit se reemplazan por líneas de resumen.
> El registro de QUÉ cambió está en el archivo de reporte de cada task.

Workspace: `F:\AI\MM\void-hunter-3d\.superpowers\sdd\2026-10-24-ost-loop-volumes-crosshair\`
Contexto compartido: `brief-00-common.md`

## Pre-flight scan (controller, antes de Task 1)

El plan se leyó completo y se verificó contra el código real. Hallazgos:

- **P1 — Task 1, Step 2 vs Step 4 (contradicción interna del plan).** El `setBgmMode` del
  plan asigna `this.trackSource` DESPUÉS del early-return `if (!ctx || !bus) return`.
  Pero `Game` llama `setBgmMode('title')` en su constructor, **antes** de que exista el
  AudioContext → el source nunca se elige como 'loop' en el arranque, y `startBgm()` cae
  en la rama del synth. Resultado: el título del boot suena con el patrón sintetizado, no
  con el loop de 24 s — justo lo contrario de lo que pide el Step 4 del plan
  (`title → currentSource: "loop"`) y de lo que pidió el usuario.
  **Resolución:** el criterio de aceptación del Step 4 manda. `trackSource` se asigna
  ANTES del guard, y `startBgm()` prefiere la pista cuando no está rota.
- **P2 — Task 7, Step 3 (bug de convención de ángulo).** El check del plan compara
  `shotDeg` (ángulo VECTOR, `atan2(vy,vx)`) contra `aimDeg` (rotación MESH). Difieren en
  90° — el propio harness lo documenta en `tools/aim-check.mjs:204-208`. El check tal
  como está escrito nunca puede pasar con tolerancia de 1°.
  **Resolución:** se compara contra `atan2(aimY, aimX)`, que es la convención real.
- **P3 — Task 7, Step 3 (carrera de timing).** El check del plan compara el heading de
  un disparo contra el aim *actual*, con la nave todavía moviéndose → error no
  determinístico. Se rediseñó el bloque de checks (mismos nombres, mismas tolerancias)
  para que sea determinista. Ver el brief de Task 7.
- **P4 — Task 5, Step 1 (leak).** El `pointerleave` del plan se registra sin `detach`.
  El resto de listeners de `Input.ts` se desmontan en `this.detach`. Se pide registrar
  el listener **y** su `detach` — no contradice el plan, lo completa.

Los cuatro son de implementación, no de requisito: ninguno cambia lo que el usuario pidió.
Se registran acá para que la revisión final los vea.

---

## Task 1: Loop de 24 s con fades + selección por modo

**Status: complete** (review clean tras 1 fix round)

- Implementador: worker (round 1 + fix round 1 sobre el mismo agente).
- Revisión de task: **APROBADO** (spec 0 desviaciones; calidad con 4 reservas).
- Fix round 1/5: 5 cambios (F1..F5) → re-revisión: **TODOS RESUELTOS**.
- Archivos tocados: `src/audio/TrackPlayer.ts` (reescritura), `src/audio/Synth.ts`,
  `vite.config.ts`, `src/assets.d.ts`.
- Evidencia: `src/audio/TrackPlayer.ts`, `src/audio/Synth.ts`, `task-1-report.md`.

### Task 1: minor (deferred) —_gain huérfano en el catch de `startIfReady()`_

`src/audio/TrackPlayer.ts:261-293`: el `GainNode` se crea como variable local dentro del
`try` (línea 262) y sólo se asigna a `this.gain` en la línea 274, **después** de las
llamadas que pueden lanzar (`createBufferSource`, `src.start`). Si una de esas lanza, el
`catch` lee `this.gain`, que sigue siendo `null` → el gain real, ya conectado al bus en
la línea 264, **nunca se desconecta**: queda huérfano y silencioso en cada arranque
fallido. Es el bug que F1 pretendía cerrar, en versión zombie.
Fix de 4 líneas: declarar `let gain: GainNode | null = null;` antes del `try`, asignarlo
dentro y usar esa variable en el `catch`.
**Pendiente para la revisión final.** Rango: menor, pero deja F1 incompleto.

### Task 1: minor (deferred) — `stopSource` anula el estado antes del fade

`src/audio/TrackPlayer.ts:198-210`: `this.source` / `this.gain` / `this.sourceKind` se
ponen en `null` de inmediato, pero el source sigue sonando 30 ms durante el fade-out →
`track.playing`, `currentSource` y `bgmPlaying` reportan "parado" durante ese hueco.
Cosmético (30 ms).

### Task 1: minor (deferred) — citas de línea del reporte desfasadas

`task-1-report.md:103-110`: las líneas citadas para los cambios del fix round 1 no
coinciden con el archivo final. Sólo afecta la navegación del reporte.

### Task 1: parked — "resume no restaura el bus" (Game.ts:219)

Un revisor propuso cambiar `resume: () => this.setPhase('PLAYING')` por `togglePause()`.
**Rechazado con fundamento:** el listener de teclado de `Game` (`bindUi()`, constructor)
se registra antes que el del HUD (`hud.bind()`, en `start()`), así que para Enter/Escape
corre primero y ya reanuda con audio (`togglePause()` → `synth.startBgm()`). El
`a.resume()` del HUD queda como red de seguridad inofensiva: el HUD lee `this.phase` de su
último frame (un frame desactualizado), así que ve `PAUSED` y llama `a.resume()` cuando
la fase ya es `PLAYING` → `setPhase('PLAYING')` es un no-op.
Cambiarlo a `togglePause()` **introduciría un bug nuevo**: el handler del HUD vería `PAUSED`
(desactualizado) y llamaría `togglePause()` con la fase ya en `PLAYING` → pausaría de
nuevo (pausa → reanuda → pausa). El código queda como está.

### Task 1: nota — el HTML single-file quedó desactualizado

`void-hunter-3d.html` es de la 14:59 y el código fuente es de la 23:57: el artefacto que
el usuario abre con doble clic todavía no tiene el loop de 24 s. **Es trabajo de la Task 8**
(no es un defecto de la Task 1).

---

## Task 2: Volúmenes — SFX −15%, laser −35%

**Status: complete** (review clean, sin fix round)

- Archivos tocados: `src/audio/Synth.ts` (constantes + voz del laser + 2 getters) y
  `src/core/Game.ts` (sólo el probe `debug.audio()`).
- Revisión de task: **APROBADO** — spec 0 desviaciones (diff real pre→post), calidad
  APROBADO. Cero hallazgos Críticos o Importantes.
- Verificado por lectura: `sfxBus.gain` tiene **una sola** escritura en todo el repo
  (`Synth.ts:394`), así que el −15% se sostiene por construcción. Las dos rutas del laser
  (`startLaser` y `laserTick`) pasan por `sfxBus` → efectivo `0.22·gain·0.8 × 0.85 =
  0.1496·gain` vs `0.22·gain` original = **×0.68 exacto**. `DEFAULT_VOLUME` y
  `BGM_BUS_GAIN` intactos.
- `LASER_GAIN_SCALE` aparece en 2 sitios: `startLaser` y `laserTick`. Ninguna otra receta
  de SFX tocada.
- Evidencia: `task-2-report.md`.

### Task 2: minor (deferred) — el limiter compartido

`Synth.ts:381-391`: `sfxBus` y la rama BGM **suman en `master` antes del `limiter`**.
Bajar el bus de SFX un 15% reduce lo que entra al compresor → menos gain reduction → el
BGM puede salir fraccionalmente más alto a nivel absoluto. "El BGM no baja" se cumple a
nivel de ganancia de bus (`bgmBus` intacto en 0.9), no necesariamente a nivel percibido.
No hay fix exigido por el spec; la magnitud no es determinable por lectura.

### Task 2: minor (deferred) — citas de línea desfasadas en el reporte

`task-2-report.md:99-101`: `sfxBus.gain` citado en `Synth.ts:380` (real 394),
`laserTick` en 715-724 (real 719-729), getters en 438-447 (real 439-447). Sólo
navegación. Es el mismo tipo de desfase ya anotado como minor de Task 1.

---

## Task 3: Aim instantáneo

**Status: complete** (review clean, sin fix round)

- Archivos tocados: `src/sim/World.ts` (snap del aim + imports) y `src/core/settings.ts`
  (borrado de `PLAYER_AIM_LERP_PER_S`).
- Revisión de task: **APROBADO** — spec byte-exacto, calidad APROBADO, 0 hallazgos
  Críticos o Importantes.
- `src/core/Game.ts` **no** fue tocado (ver P5).
- Evidencia: `task-3-report.md`, `aimcheck-aim/report.json` (9/9).

### Task 3: desviación del plan (P5) — dónde va `updateMatrixWorld()`

El plan pedía `this.rig.camera.updateMatrixWorld()` al principio de `tick()`. Se decidió
**no ponerlo ahí**: dentro de `tick()` la cámara todavía no se movió (se mueve más abajo,
en `rig.update()`), así que su matriz de mundo es la misma de la línea anterior y la
llamada no cambia nada. El lugar donde sí importa es `render()`, justo antes de proyectar
el puntero para la mira 3D: ahí la cámara **ya** se movió y la matriz tiene que
reflejarlo, o el reticle queda desfasado del cursor por un movimiento de cámara (son
cientos de píxeles). **Se aplica en la Task 6.**

### Task 3: el error de 7.2° del aim-check es artefacto de medición

El aim-check mide la diferencia entre `aimDeg` y la dirección al cursor **fuera** del
frame. Dentro de un frame con K ticks, los K ticks proyectan el puntero con la cámara
de antes de los K movimientos de cámara, mientras la medición usa la cámara posterior.
El puntero "world" se desplaza ~0.2-0.35 u y, a la distancia real nave→cursor que reporta
el harness (~3 u), eso da `atan(0.3/3) ≈ 5-7°`. El residuo es **timing de la cámara**,
no el snap: la corrida de la Task 2 (con lerp todavía activo) dio el mismo 7.2°, y el
rango histórico de 18 corridas es 2.3°-11.7°. El aim en sí es exacto.

### Task 3: minor (deferred) — JSDoc de `aimDeg` obsoleto

`src/sim/World.ts:249-255`: decía que el aim se "smoothed along the shortest arc"
(ya no existe) y que "+90 es a la derecha" (nunca fue cierto: con
`aimDeg = atan2(-dx, dy)`, −90 es a la derecha). **Se corrige en la Task 4**, que ya
edita ese archivo.

### Task 3: minor (deferred) — el roll de la cámara nunca se aplica

`src/render/CameraRig.ts:178-182`: `camera.rotation.z = roll` queda sobrescrito por el
`lookAt()` siguiente, así que el roll (hasta ±7°) nunca llega a la cámara. **Pre-existente,
fuera de scope.** No lo arreglo: es una decisión de diseño del rig, no de este plan, y
cambiarlo alteraría el framing que el usuario ya aprobó.

---

## Task 4: Disparos con rumbo fijo

**Status: complete** (review clean, sin fix round)

- Archivo tocado: `src/sim/World.ts` (borrado del bloque de homing + JSDoc de `aimDeg`).
- Revisión de task: **APROBADO** — 0 hallazgos Críticos ni Importantes.
- Verificado por lectura: las balas normales del jugador conservan su vector `(vx, vy)`
  desde el disparo hasta morir; nada en `src/` reescribe sus componentes después del
  spawn. La velocidad se escribe una sola vez, en `firePlasma` (826-827) y
  `fireMissile` (847-848).
- Evidencia: `task-4-report.md`, aim-check 9/9.

### Task 4: corrección de premisa — el misil homing es del JUGADOR

El brief (y el plan) llamaban "misil enemiga" al `b.style === 4`. **Es del jugador**:
lo dispara `fireMissile()` (`friendly = true`, `style = 4`) y homea hacia los enemigos.
Lo que está exento del requisito "las balas no cambian de rumbo" son los **disparos
normales** del jugador (`firePlasma`, style 0) — el misil sigue homeando **a
propósito**, porque es un misil teledirigido por diseño. Antes del borrado, el bloque de
homing también le pisaba la velocidad al misil, pero la rama `style === 4` la
reescribía después, así que el comportamiento del misil no cambió ✓.

### Task 4: minor (deferred) — el comentario de `Bullet.style` no aclara el style 4

`src/sim/World.ts:130`: el comentario del campo `style` no dice que 4 = misil del
jugador, y eso puede inducir a "arreglar" la rama 4 thinking que es enemiga.

### Task 4: minor (deferred) — el check viejo no valida el invariante nuevo

La fila `shots leave along the nose` siguió en verde (9/9) porque compara el rumbo de
una bala con el aim **actual** con el cursor quieto 250 ms antes: es un snapshot, no el
invariante de "el rumbo nunca cambia". Ese snapshot lo reemplaza la Task 7 con dos
checks que sí lo validan.

### Task 4: minor (deferred) — mensaje obsoleto en el harness

`tools/aim-check.mjs:225`: "tolerance 20° covers the remaining smoothing lag" — el
smoothing ya no existe desde la Task 3. **Se corrige en la Task 7**, que ya edita ese
archivo.

---

## Task 5: Cursor del SO oculto

**Status: complete** (fix round 1/5 → 2 addressed, 0 open — review clean)

- Archivos tocados: `src/core/Input.ts`, `src/core/Game.ts`, `src/ui/hud.css`.
- Revisión de task: **PASS** — 0 desviaciones de spec. 2 hallazgos Importantes, 3 Menores.
- Fix round 1/5: F1 (`onBlur` no limpiaba `pointer.active` → la nave seguía
  persiguiendo con NDC viejo tras un Alt+Tab) y F2 (`dispose()` dejaba la clase
  `vh-cursor-hidden` pegada en `<body>`). Re-revisión: **TODOS RESUELTOS**, sin roturas
  nuevas.
- Evidencia: `task-5-report.md` (sección `## Fix round 1/5`).

### Task 5: parked — "gatear el cursor del SO por fase"

Un revisor propuso que `syncCursorVisibility()` mirara la fase (`pointerOwned`) y sólo
ocultara el cursor durante el juego, porque hasta que llegue la Task 6 no hay nada que
reemplace al cursor en los menús. **Rechazado:** por spec la mira 3D es visible en
**todas** las fases (incluido el título) mientras el puntero esté sobre la página, y la
Task 6 la implementa así. Gatear por fase dejaría el cursor del SO **y** el reticle
visibles a la vez en los menús. El problema real que señalaba el revisor (falta de
feedback) desaparece con la Task 6.

### Task 5: minor (deferred) — el NDC puede salirse de [-1,1]

`src/core/Input.ts:94-100` (pre-existente): `updatePointer` calcula el NDC contra el
rect del **canvas**, así que si el puntero está sobre un toggle del HUD (que tiene
`pointer-events: auto` y está fuera del canvas) el NDC queda fuera de [-1,1] y el
puntero se proyecta fuera del campo. No lo introduce esta task y no se corrigió.

### Task 5: minor (deferred) — `dispose()` deja `cursorHidden = true`

`src/core/Game.ts:930`: se quita la clase del `<body>` pero el flag interno queda en
`true`; si esa misma instancia volviera a renderizar, `syncCursorVisibility()` haría
early-return y no repondría la clase. Teórico: `running = false` corta el loop y
`dispose()` no tiene ningún caller en `src/`.

---

## Task 6: Mira roja 3D

**Status: complete** (review clean, sin fix round)

- Archivos tocados: `src/render/Crosshair.ts` (**nuevo**), `src/render/FieldRenderer.ts`,
  `src/core/Game.ts`.
- Revisión de task: **APROBADO** — `Crosshair.ts` idéntico byte a byte al brief (2602
  chars, LF, 96 líneas). 0 hallazgos Importantes, 5 Menores.
- Verificado por el revisor: la geometría del reticle es simétrica de 4 ejes con el
  centro en (64,64) ⇒ el centro de la textura = el centro del sprite = el punto
  proyectado (el flip V del canvas no lo descentra). `renderOrder 30` es el máximo de
  todo `src/` (partículas 20, shockwave 18, laser 16) ⇒ siempre encima, sin duplicado.
  `Camera.updateMatrixWorld()` refresca `matrixWorld` **y** `matrixWorldInverse` ✓.
- Evidencia: `task-6-report.md`, capturas en `aimcheck-crosshair/` (12 PNG + report.json).

### Task 6: minor (deferred) — el trazo del reticle es de ~1.3 px

`src/render/Crosshair.ts`: el sprite mide 1.2 u ≈ 23 px de diámetro, pero los brazos sólo
llegan a 50/64 ⇒ el cruz **visible** mide ~18 px de lado a lado, con un hueco de ~3 px y
un trazo de ~1.25 px a 1x DPI. Comparable en tamaño al cursor del SO que reemplaza, pero
fino. Si el usuario lo quiere más rotundo, el cambio es una línea (`SIZE` y `lineWidth`
en `Crosshair.ts`). **Se deja como está**: el plan aprobado dice 1.2 u.

### Task 6: minor (deferred) — `hideAll()` no oculta el crosshair

`src/render/FieldRenderer.ts:623`: "ocultar todo" ya no es literalmente cierto (el
crosshair queda visible). Inocuo: `render()` lo vuelve a mostrar cada frame.

### Task 6: minor (deferred) — parallax radial de ~0.5-1.5 px

El puntero se proyecta a z=0 y el sprite vive a z=0.4 (`Z.player + 0.4`): el paralaje
radial mueve el reticle ~1 px hacia los bordes. Es por diseño (evita la coplanaridad
con el casco del jugador) y por eso el check de la Task 7 usa 3 px de tolerancia.

### Task 6: minor (deferred) — las citas de línea del reporte están corridas

`task-6-report.md`: dice "118 líneas" (son 96) y sus rangos de línea son los del brief,
no los del archivo.

---

## Task 7: Checks del harness (9 → 12)

**Status: complete** (fix round 1/5 → 3 addressed, 0 open — re-review limpia)

- Archivos tocados: `tools/aim-check.mjs` y `src/core/Game.ts` (sólo el probe
  `crosshair()`).
- **12/12 checks passed** (evidencia: `aimcheck-task-7/report.json` y
  `aimcheck-task-7-fix1/report.json`).
- Lo que ahora miden los checks nuevos:

| Check | Medición real |
|---|---|
| `shot heading never changes` | drift **0.000°** mientras el aim se movía **160.6°** |
| `shot heading matches aim at rest` | error **0.000°** con el cursor quieto |
| `crosshair tracks the mouse` | **1.00 px** en juego, **0.62 px** en el título, visible en ambas |
| `audio mix gains` | sfx **0.85**, laser **0.8**, efectivo **0.68**, `ctx=running` |
| `nose tracks the pointer` | peor error **3.3°** en 7 objetivos (venía de 7.2°) |

- El check de rumbo **no puede dar falso verde**: el drift de 0.000° con el aim moviéndose
  160.6° es la prueba de que la bala no corrige su rumbo; y la aserción exige que el aim
  se haya movido de verdad (> 20°), así que un aim congelado no lo deja pasar.
- Fix round 1/5 (2 Importantes de robustez cerrados):
  - **F1** — el check de audio ahora exige `mix.ctx === 'running'`: antes pasaba igual
    con el grafo de audio muerto, porque `Synth.sfxBusGain` devuelve la constante cuando
    `sfxBus` es null.
  - **F2** — los checks de rumbo ahora exigen una bala **nueva**: `shotsFired` grow +
    `shotAge < 0.3 s` (`fresh=true`, edad medida 0.067 s). Antes, con una bala vieja
    viva, el drift podía dar 0 sin que hubiera hubo disparo nuevo.
  - **F3** — comentario obsoleto "shots follow the nose" corregido.
- Corrección de premisa del brief: el nombre de la primera fila es dinámico
  (`camera at CAMERA_DISTANCE = 60`), no `= 46` — el harness lee la constante viva de
  `src/core/settings.ts` justamente para no quedar desactualizado.

### Task 7: minor (deferred) — `ensureAlive` acepta la fase BRIEFING

`tools/aim-check.mjs:317`: el helper de reaparición acepta `BRIEFING` sin assertar que
la fase sea `PLAYING`. Inocuo hoy (el harness duerme 5 s y llega a `PLAYING`).

---

## Task 8: Verificación final + README + HTML single-file

**Status: complete** (implementado; el fix round de la Task 7 se aplicó después)

- Archivos tocados: `README.md`, `void-hunter-3d.html` (regenerado), `docs/superpowers/progress.log`.
- `npx tsc --noEmit` limpio · `npx vite build` limpio (48 módulos).
- **aim-check 12/12** sobre `http://localhost:4173/?capture=1` **y** sobre
  `file:///F:/AI/MM/void-hunter-3d/void-hunter-3d.html`.
- **playtest: 0 errores, 0 warnings.**
- `npm run single` + `npm run verify` → OK, autocontenido, 0 referencias externas.
- **`void-hunter-3d.html` = 9 511 840 bytes (9.07 MB)**, 1 `<script>`, 0 externos.
- README actualizado en las 9 ediciones (3a–3i): Tamaño, tabla de "Qué cambió"
  (fila Audio), Controles (fila Apuntar + fila Mira nueva), Puntería (fila "Morro de la
  nave" + fila "Disparos" + párrafo nuevo), Encuadre (`CAMERA_DISTANCE` 46 → **60**),
  tabla de checks (4 filas nuevas), 3 notas de implementación nuevas, conteo de
  archivos y tamaño del HTML.
- Verificado por mí en disco: 1 `<script>`, 1 `<link>` (el favicon inline SVG),
  0 `src="http`, data URI del Opus presente.

### Task 8: nota — el "1.2 MB" del encabezado no era derivable

El README decía "1.2 MB · 39 archivos + el OST" y "los 29 archivos de `src/`". La base
de conteo original no se puede reconstruir (no hay git). Se reemplazó por cifras
**medibles**: **0.63 MB** (655 954 bytes: `src` + `tools` sin scratch + raíz, sin el
OST ni el HTML compilado) y **47 archivos + el OST** (`src`=33, `tools`=6, raíz=8,
opus=1), con la base de conteo documentada en el reporte.

### Task 8: nota — tamaños del HTML

El "9.3 MB" de la sección "Para jugar" pasó a **9.1 MB** (9 511 840 bytes = 9.07 MiB),
y la línea "El crecimiento de 717 KB a 9.3 MB" se ajustó a 9.1 MB. La tabla de formatos
de audio (Opus 128k → HTML 9.3 MB) **no** se tocó: mide el experimento histórico de
codificación desde el WAV maestro, no el artefacto actual.

### Task 8: minor (deferred) — el README nombra una fila de check que no existe

`README.md:211`: la tabla de checks dice `camera dollied back`, pero el nombre real de
la fila es `camera at CAMERA_DISTANCE = 60` (dinámico). Pre-existente.

---

## Revisión final de rama

**Status: fix wave en curso**

**Veredicto del revisor: HAY QUE ARREGLAR COSAS** (no approved para mergear). El
revisor leyó el código real, los 18 "minor (deferred)" y los 2 "parked" del ledger, y
encontró 4 defectos de fondo que ninguna task vio:

- **D1 (Crítico)** — la pantalla de título queda **muda** en el flujo normal: con Enter,
  el handler de teclas de `Game` arranca la partida antes de que resuelva el unlock del
  audio, así que `if (this.phase === 'TITLE') synth.startBgm()` nunca corre → el bus
  queda en 0. El loop de 24 s nunca se escucha como loop.
- **D1b (Crítico)** — `switchBgmSource(true)` apagaba el synth **antes** de que la pista
  existiera: 300 ms - 1,5 s de silencio absoluto mientras decodifica el Opus.
- **D3 (Importante)** — el `pointermove` está en `window`: con el mouse en el letterbox
  el NDC se va a ±2,5 → la mira desaparece, el cursor del SO también, y la nariz se
  clava fuera del campo (regresión de Tasks 3+5+6).
- **D4 (Importante)** — **la pausa nunca pausa**: los dos handlers de teclado ven la misma
  tecla y el del HUD lee la fase de un frame atrás → pausa y reanuda en el mismo
  evento. Pre-existente, pero invalida el fundamento del parked T1-P1 y deja sin
  verificar el path de audio de la pausa.

**Corrección de un parked mío:** el fundamento de T1-P1 estaba invertido (yo suponía
que el `a.resume()` del HUD era un no-op inofensivo; en realidad el HUD ve `PLAYING` y
llama `a.pause()` → reanuda lo que `Game` acaba de pausar). La solución elegida no es
"que el HUD deje de actuar", sino **acciones idempotentes** (`pause`/`resume`/`start`/
`restart` como setters, no toggles) + que el handler de `Game` consuma las teclas que
ambos manejan (`f`, `Ctrl+M`). Se renueva el parked:

### T1-P1: parked — revisado y CORREGIDO

`Game.ts:223` (`resume: () => this.setPhase('PLAYING')`) queda como
`resume: () => this.resume()`, con `resume()` idempotente que además restaura el bus
(`synth.startBgm()`). El razonamiento original ("el `a.resume()` del HUD es un no-op
inofensivo") era **falso**: el HUD lee la fase de un frame atrás, así que veía `PLAYING`
y llamaba `a.pause()`. Es el defecto D4 de la revisión final.

### Revisión final: veredicto de contrato

| Contrato | Veredicto |
|---|---|
| 1. Loop de 24 s en título / victoria / game-over | **RECHAZADO** (parcial) — la source selection está bien, pero el título queda mudo en el flujo normal (D1) y hay una ventana de silencio (D1b) |
| 2. SFX −15% y laser −35% | **APROBADO** — pero el −35% era −32%: 0,85 × 0,8 = 0,68 (D9) |
| 3. Nariz al mouse, cursor oculto, mira roja | **APROBADO con reservas** — el NDC fuera de rango rompe la puntería (D3) |
| 4. Los disparos nunca cambian de rumbo | **APROBADO** — la velocidad se escribe una sola vez al dispararse |

### Revisión final: otros defectos

- **D5 (Importante)** — el harness no verificaba el OST: el check de audio sólo miraba
  las constantes del mix, nunca `mix.track`. El contrato #1 estaba sin cobertura, y por
  eso D1 era invisible para el 12/12.
- **D6 (Menor)** — el crossfade de 30 ms del swap de source superpone dos fuentes 30 ms
  (pico de nivel ~×1,2). **Se difiere.**
- **D7 (Menor)** — la mira y el aim usan matrices de cámara distintas (el aim se calcula
  en `tick()` con la matriz del frame anterior; la mira, en `render()` con la ya movida).
  **Se difiere**: arreglarlo exige cambiar el orden del frame (el `rig.update()` antes
  del sim), y eso cambia la sensación de la cámara. El residual medido (3,3°-8,6°) está
  dentro de la tolerancia de 20°.
- **D8 (Menor)** — `bgmPlaying` es código muerto. **Se resuelve** exponiéndolo en el
  probe (FW10).
- **D9 (Menor)** — la aritmética del −35% (ver arriba). **Se resuelve** (FW6).
- **D10 (Menor)** — el conteo de archivos del README no coincide con el disco por los 6
  scripts de scratch. **Se resuelve** (FW12).
- **D11 (Menor)** — el ledger decía 3,3° y la corrida final dio 8,6°: la tolerancia de
  20° del check de nariz es holgada para el ruido de timing. **Se difiere** (bajar la
  tolerancia haría el harness inestable; el invariante real lo cubre
  `shot heading matches aim at rest`, con 0,000°).

### Fix wave final (12 cambios) — aplicada

Re-revisión acotada: **TODOS RESUELTOS (12/12 ADDRESSED)**, PASS.

- `src/audio/TrackPlayer.ts` — el `GainNode` se crea como local antes de las llamadas
  que pueden lanzar y el `catch` desconecta el nodo real; 2º callback `onStart`; fade de
  entrada de 250 ms.
- `src/audio/Synth.ts` — `onTrackStarted()` (corta el scheduler cuando la pista
  arranca), `startSynthUnderlay()` (el synth queda **debajo** de la pista mientras
  decodifica: se acabaron los 300 ms - 1,5 s de silencio absoluto);
  `LASER_GAIN_SCALE = 0.65 / SFX_BUS_GAIN` → el −35% del laser ahora es exacto.
- `src/core/Game.ts` — el unlock arranca la música **sin** mirar la fase (el título ya
  no queda mudo con Enter); `pause()`/`resume()` idempotentes (la pausa ahora pausa);
  `dispose()` resetea `cursorHidden`; `debug.audio()` expone `bgmPlaying`.
- `src/core/Input.ts` — el NDC se clampea a [-1,1] (con el mouse en el letterbox la
  mira ya no desaparece ni la nariz se clava fuera del campo).
- `src/render/FieldRenderer.ts` — `hideAll()` oculta también el crosshair.
- `src/sim/World.ts` — el comentario de `Bullet.style` aclara que el style 4 es el
  misil del **jugador**.
- `tools/aim-check.mjs` — el check del OST: `audio mix and the OST track` exige
  `ctx === 'running'`, sfx 0.85, efectivo **0.65**, y que en el **título** la pista esté
  `playing` con `source === 'loop'` y en juego con `source === 'full'`.
- `README.md` — el nombre real de la fila de la cámara, la fila del check de audio, la
  fórmula del −35% y la nota del underlay.
- `.gitignore` + `tools/` — los 6 scripts de scratch movidos a `.superpowers/trash/` y la
  regla `tools/tmp-*.mjs`.

**Evidencia:** aim-check **12/12** en `http://` y en `file://` (con
`title: loop playing=true`, `play: full playing=true`, `effective=0.6500`),
playtest **0 errores / 0 warnings**, `npm run verify` OK, HTML de **9 512 590 bytes**.

### Fix wave round 2 — aplicada

Cambio único: en `src/core/Game.ts` se borraron los dos bloques del handler de teclas
que manejaban `Ctrl+M` (mute) y `f` (post-FX), con sus `stopImmediatePropagation()`. El
HUD queda como único dueño de esas dos teclas (hacen exactamente lo mismo, y el HUD además
refresca el cartel del mute). Se cae el `stopImmediatePropagation` y con él el defecto
del unlock.

**Medido antes/después (el implementador capturó el "before" con el código viejo):**

| Primer gesto | Antes | Después |
|---|---|---|
| click | `ctx=running` | `ctx=running` ✓ |
| `f` | **`ctx=none`** (audio bloqueado) | `ctx=running` ✓ |
| `Ctrl+M` | juego **mudo** con el cartel diciendo "ON" | `ctx=running` + cartel "OFF" ✓ |

**Nota sobre mi brief:** pedí `muted === false` después de un `Ctrl+M`, lo cual es
contradictorio (apretar Ctrl+M tiene que mutear). El implementador lo detectó, no forzó
el valor y midió el antes/después. La aserción correcta era "el audio queda desbloqueado
y el cartel refleja el estado real" ✓.

**Verificación final:** tsc 0 errores · vite build 0 errores · aim-check **12/12** en
`http://` y en `file://` · playtest **0 errores / 0 warnings** · `npm run single` +
`npm run verify` OK → **`void-hunter-3d.html` = 9 512 388 bytes** (1 `<script>`, 0
referencias externas, Opus embebido).

**Confirmación visual:** `playtest-wave2/07-paused.png` muestra la pantalla de pausa
("SYSTEM HOLD / PAUSED / SIMULATION SUSPENDED") — antes de este fix la captura mostraba
el juego corriendo, porque la pausa se pausaba y se reanudaba en el mismo evento.
`playtest-wave2/06-combat-30.png` muestra el reticle rojo en la posición del puntero.

---

## Estado final del plan

**Status: COMPLETO**

- 8 tasks + 3 fix rounds (Task 1, Task 5, Task 7) + revisión final de rama + fix wave
  (12 cambios) + fix wave round 2.
- Todas las revisiones: spec APROBADO, calidad APROBADO, sin hallazgos Críticos ni
  Importantes abiertos.
- Evidencia final: aim-check 12/12 (http + file://), playtest 0/0, HTML de 9.51 MB
  autocontenido.

### Pendientes declarados (no bloquean, son decisiones o pre-existentes)

- **El trazo del reticle** mide ~1,3 px a 1x DPI (el cruz visible, ~18 px). Es lo que
  dice el plan aprobado (1,2 u). Si lo querés más rotundo: `SIZE` y `lineWidth` en
  `src/render/Crosshair.ts`.
- **D7**: la mira y el aim usan matrices de cámara distintas (el aim se calcula en
  `tick()`, la mira en `render()`). El residual medido es 3,3°-8,6°, dentro de la
  tolerancia de 20° del check. Arreglarlo exige mover el `rig.update()` antes del sim,
  y eso cambia la sensación de la cámara.
- **D6**: el crossfade de 30 ms entre sources se solapan 30 ms (pico de nivel ~×1,2).
- **La pausa no cubre BOSS_INTRO ni BRIEFING** (pre-existente).
- **Las balas siguen moviéndose durante la pausa** (pre-existente).
- `mix.ctx` del probe lee `synth.ready`, no `ctx.state`: un contexto suspendido diría
  "running".
- Las citas de línea de los reportes old sonapproximadas (navegación).
