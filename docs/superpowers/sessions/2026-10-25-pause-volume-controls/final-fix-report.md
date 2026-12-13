# Final fix wave — "Pantalla de pausa con control de volumen" (FW1..FW11)

**Status:** DONE_WITH_CONCERNS

Los 11 cambios del brief están aplicados y verificados. El `aim-check` da **15/15**
en tres corridas seguidas de `http://` y en `file://`, el playtest da 0 errores /
0 warnings y `npm run verify` da OK. La wave se cierra con **dos desviaciones
documentadas del brief**, las dos en el harness y ninguna en las tolerancias:
el guard del `restErr` (FW4b) y el número del bus de música del check de
ganancias (FW2c). El detalle está en *Desviaciones del brief*.

---

## Changes made

### FW1 — el check de volúmenes cubre los seis botones y las dos fases
- `tools/aim-check.mjs:500-582` — el bloque de volúmenes se reescribió: helpers
  `readVol()` / `readMix()` / `readStored()` / `clickVol(key, dir)`, lectura de la
  fase en pausa (`phasePaused === 'PAUSED'`), **los seis botones** (cada fila sube
  un paso y vuelve a bajarlo: `music`, `sfx`, `master`), lectura del DOM + del
  probe + del `localStorage` en los tres sitios, y **reanudar** con
  `phaseResumed === 'PLAYING'`.
- `tools/aim-check.mjs:553` — el check `the pause screen has three volume controls`
  (sustituye al viejo, que sólo clickeaba un botón).
- Se conserva la tolerancia `near(a, b) = |a-b| < 1e-6` del brief.

### FW2 — el probe expone la ganancia aplicada, no sólo el nivel
- `src/audio/Synth.ts:454-462` — dos getters nuevos junto a `sfxBusGain`:
  `bgmBusGain` (`this.bgmBus?.gain.value ?? 0`) y `masterGain`
  (`this.master?.gain.value ?? 0`).
- `src/core/Game.ts:1127-1128` — el probe `audio:` expone `bgmBusGain` y
  `masterGain`.
- `tools/aim-check.mjs:590-610` — check nuevo
  `the audio buses run at the levels the player set`.

### FW3 — el volumen tiene que sobrevivir a un reload
- `tools/aim-check.mjs:624-637` — al final del harness (después de
  `no page errors`): `page.reload()` → `readMix()` → check
  `the volume mix survives a reload` (`musicVolume === 0.95`, un valor que no
  puede ser el default).

### FW4 — el flake del settle (la parte importante de la wave)
- `tools/aim-check.mjs:332-375` — el bucle de settle ahora exige la
  **precondición física**: sin hitstop, sin slow-mo y la nave casi quieta
  (`|speed| < 0.35`), más dos muestras seguidas con el mismo ángulo. El
 原来的 proxy (ángulo estable) era en realidad el aim *retenido por el deadzone*.
- `tools/aim-check.mjs:424-445` — el `restErr` compara el rumbo de la bala
  contra el aim muestreado **justo antes del disparo** (`aimVecDeg(before)`), no
  contra el probe de 117 ms después; y el detalle del check reporta la
  **deriva diagnóstica** entre el disparo y el probe (`aim drift …`).
- `tools/aim-check.mjs:353-364` — línea de diagnóstico activada por
  `VH_DEBUG_SETTLE=1` (velocidad, ángulo, hitstop, slowmoFactor, fase, hp por
  muestra). Es lo que permitió cerrar el flake; sin la variable de entorno no
  imprime nada.
- **La tolerancia de 1° no se tocó.** El umbral de velocidad (0.35) y el de
  ángulo (0.05°) son los del brief.

### FW5 — el HUD pinta los porcentajes con el helper del proyecto
- `src/ui/Hud.ts:494-499` — `setVolumes()` usa `pct(v[key])` (el mismo helper
  que la precisión y el láser) en vez de `Math.round(v[key] * 100)`.

### FW6 — el primer pintado no queda viejo; el nombre de la variable no tapa al helper
- `src/ui/Hud.ts:657` — el loop de `mkVolumeRows()` usa `initial` en vez de
  `pct` (que **tapaba** el helper `pct` del módulo).
- `src/core/Game.ts:211-218` — después de `this.loadVolumes()`, el `Game` pinta
  los niveles restaurados en el HUD: la primera pantalla de pausa nunca muestra
  los defaults si el jugador tenía otros niveles guardados.

### FW7 — la pausa entra en una ventana baja
- `src/ui/hud.css:600-610` — **dentro** del media query `@media (max-height: 420px)`
  que ya existía (no se creó uno nuevo): `.vh-hud__vols`, `.vh-hud__vol`,
  `.vh-hud__vol-label`, `.vh-hud__vol-btn` y `.vh-hud__vol-val` se achican.

### FW8 — el claim de accesibilidad del spec era falso
- `docs/superpowers/specs/2026-10-25-pause-volume-controls-design.md:119-122` —
  el claim "con Tab y Enter/Space funcionan sin código extra" se corrigió: el
  `Input` previene `' '` y `'Tab'` en la ventana, así que el foco por teclado no
  llega a los botones, y Enter estando en pausa además reanuda la partida.
  **El comportamiento del input no se tocó.**

### FW9 — un solo nombre para el check, y los pasos reales
- `docs/superpowers/specs/2026-10-25-pause-volume-controls-design.md:197-222` —
  §6.1 renombrado a `the pause screen has three volume controls` (el nombre del
  harness) y la lista de pasos reescrita para describir lo que el harness hace
  de verdad (los seis botones, las dos fases, las ganancias aplicadas y el
  reload). "12 → 13" pasó a "12 → 15".
- `…design.md:232,235` — el §6.2 pasa de 13/13 a **15/15** (los dos números que
  quedaron viejos tras la wave).

### FW10 — la tabla de checks del README
- `README.md:219-221` — tres filas nuevas después de la del audio:
  `the pause screen has three volume controls`,
  `the audio buses run at the levels the player set` y
  `the volume mix survives a reload`.

### FW11 — un `NaN` no puede silenciar el juego
- `src/audio/Synth.ts:489-491` y `src/audio/Synth.ts:502-504` —
  `if (!Number.isFinite(v)) return;` en `setMusicVolume()` y `setSfxVolume()`.

### Campos de probe agregados (FW4)
- `src/core/Game.ts:1180` — **`slowmoFactor`**: el probe exponía el mismo valor
  con el nombre `slowmo`, y el brief pide el nombre `slowmoFactor`. Se agregó el
  campo con su nombre (el `slowmo` viejo se queda, no se rompe nada).
- `speed` **ya existía** (`Math.hypot(p.vx, p.vy)`), igual que `hitstop` y
  `aimX` / `aimY` / `aimDeg` / `shotDeg` / `shotAge`.

### Fuera del alcance, sólo reportado
- `src/core/Input.ts:68-72` — el `preventDefault()` de `' '` y `'Tab'` se queda
  (fuera de scope); el claim del spec se corrigió en su lugar (FW8).

---

## Validation

### `npx tsc --noEmit`
```
Set-Location 'F:\AI\MM\void-hunter-3d'; npx tsc --noEmit
tsc exit=0
```
Sin output: **0 errores**.

### `npx vite build`
```
vite v5.4.21 building for production...
✓ 48 modules transformed.
dist/index.html                 2.08 kB │ gzip:   1.09 kB
dist/assets/style-BXdhoyv6.css 16.46 kB │ gzip:   3.77 kB
dist/assets/three-CuZ-T0YO.js  497.92 kB │ gzip: 127.70 kB
dist/assets/index-C2ushEIx.js 9,000.18 kB │ gzip: 6,658.27 kB
✓ built in 1.90s
build exit=0
```
**0 errores.**

### `aim-check` — TRES corridas seguidas en `http://localhost:4173/?capture=1`
`node tools/aim-check.mjs "http://localhost:4173/?capture=1" aimcheck-run<N>`

**Corrida 1 — 15/15**
```
camera at CAMERA_DISTANCE = 60                          True   camZ=60.00 fov=42
whole 30-unit playfield is inside the frame             True   visible height=46.1 units (was ~26 at the old dolly)
enemies face DOWN the screen                            True   3 live, mean nose-Y=-1.00 (-1 = straight down), 100% down · {"scout":1}
nose tracks the pointer                                 True   worst error 2.8° across 7 targets (tolerance 20° covers the frame-timing residual of the pointer projection)
ship settles on the cursor                              True   ship=(0.6, 4.0) cursor=(3.1, 6.0) gap=3.15u after 0.6s in 2 polls (dead=false hp=28) — was ~400u before the aliasing fix
laser beam is drawn along the aim                       True   beam=-45.6° aim=-45.6° (Δ0.00°) active=true
shot heading never changes                              True   drift 0.000° while the aim moved 161.9° (shot 160.2° → 160.2°, settled=true, fresh=true)
shot heading matches aim at rest                        True   error 0.000° with a still cursor (fresh=true, age=0.100s, aim drift between the shot and the probe 0.000°)
crosshair tracks the mouse                              True   play: 1.01 px, visible=true; title: 0.62 px, visible=true
audio mix and the OST track                             True   sfx=0.8500000238418579 laser=0.7647058823529412 effective=0.6500; title: loop playing=true; play: full playing=true
the pause screen has three volume controls              True   paused=PAUSED resumed=PLAYING; before 90%/85%/80% → after 90%/85%/80% → 95%; stored={"music":0.9,"sfx":0.85,"master":0.8}
the audio buses run at the levels the player set        True   bgm=0.9500 (level 0.9500000000000001) sfx=0.8500 master=0.8000
playfield is not black                                  True   {"litRatio":0.133,"info":"30 fps · frame 554 · post off"}
no page errors                                          True
the volume mix survives a reload                        True   musicVolume=0.9500000000000001
```

**Corrida 2 — 15/15**
```
camera at CAMERA_DISTANCE = 60                          True   camZ=60.00 fov=42
whole 30-unit playfield is inside the frame             True   visible height=46.1 units (was ~26 at the old dolly)
enemies face DOWN the screen                            True   3 live, mean nose-Y=-1.00 (-1 = straight down), 100% down · {"scout":1}
nose tracks the pointer                                 True   worst error 3.3° across 7 targets (tolerance 20° covers the frame-timing residual of the pointer projection)
ship settles on the cursor                              True   ship=(1.1, 4.3) cursor=(3.3, 5.9) gap=2.73u after 0.6s in 2 polls (dead=false hp=25) — was ~400u before the aliasing fix
laser beam is drawn along the aim                       True   beam=-46.7° aim=-46.7° (Δ0.00°) active=true
shot heading never changes                              True   drift 0.000° while the aim moved 162.7° (shot 160.9° → 160.9°, settled=true, fresh=true)
shot heading matches aim at rest                        True   error 0.000° with a still cursor (fresh=true, age=0.100s, aim drift between the shot and the probe 0.000°)
crosshair tracks the mouse                              True   play: 1.00 px, visible=true; title: 0.62 px, visible=true
audio mix and the OST track                             True   sfx=0.8500000238418579 laser=0.7647058823529412 effective=0.6500; title: loop playing=true; play: full playing=true
the pause screen has three volume controls              True   paused=PAUSED resumed=PLAYING; before 90%/85%/80% → after 90%/85%/80% → 95%; stored={"music":0.9,"sfx":0.85,"master":0.8}
the audio buses run at the levels the player set        True   bgm=0.9500 (level 0.9500000000000001) sfx=0.8500 master=0.8000
playfield is not black                                  True   {"litRatio":0.799,"info":"30 fps · frame 619 · post off"}
no page errors                                          True
the volume mix survives a reload                        True   musicVolume=0.9500000000000001
```

**Corrida 3 — 15/15**
```
camera at CAMERA_DISTANCE = 60                          True   camZ=60.00 fov=42
whole 30-unit playfield is inside the frame             True   visible height=46.1 units (was ~26 at the old dolly)
enemies face DOWN the screen                            True   3 live, mean nose-Y=-1.00 (-1 = straight down), 100% down · {"scout":1}
nose tracks the pointer                                 True   worst error 3.3° across 7 targets (tolerance 20° covers the frame-timing residual of the pointer projection)
ship settles on the cursor                              True   ship=(0.8, 4.3) cursor=(3.2, 5.9) gap=2.86u after 0.6s in 2 polls (dead=false hp=27) — was ~400u before the aliasing fix
laser beam is drawn along the aim                       True   beam=-47.0° aim=-47.0° (Δ0.00°) active=true
shot heading never changes                              True   drift 0.000° while the aim moved 161.2° (shot 160.4° → 160.4°, settled=true, fresh=true)
shot heading matches aim at rest                        True   error 0.000° with a still cursor (fresh=true, age=0.100s, aim drift between the shot and the probe 0.000°)
crosshair tracks the mouse                              True   play: 1.00 px, visible=true; title: 0.62 px, visible=true
audio mix and the OST track                             True   sfx=0.8500000238418579 laser=0.7647058823529412 effective=0.6500; title: loop playing=true; play: full playing=true
the pause screen has three volume controls              True   paused=PAUSED resumed=PLAYING; before 90%/85%/80% → after 90%/85%/80% → 95%; stored={"music":0.9,"sfx":0.85,"master":0.8}
the audio buses run at the levels the player set        True   bgm=0.9500 (level 0.9500000000000001) sfx=0.8500 master=0.8000
playfield is not black                                  True   {"litRatio":0.135,"info":"30 fps · frame 546 · post off"}
no page errors                                          True
the volume mix survives a reload                        True   musicVolume=0.9500000000000001
```

### `aim-check` contra `file://` — 15/15
`node tools/aim-check.mjs "file:///F:/AI/MM/void-hunter-3d/void-hunter-3d.html" aimcheck-file`
```
camera at CAMERA_DISTANCE = 60                          True   camZ=60.00 fov=42
whole 30-unit playfield is inside the frame             True   visible height=46.1 units (was ~26 at the old dolly)
enemies face DOWN the screen                            True   3 live, mean nose-Y=-1.00 (-1 = straight down), 100% down · {"scout":1}
nose tracks the pointer                                 True   worst error 7.3° across 7 targets (tolerance 20° covers the frame-timing residual of the pointer projection)
ship settles on the cursor                              True   ship=(0.8, 4.3) cursor=(3.2, 5.9) gap=2.86u after 0.6s in 2 polls (dead=false hp=27) — was ~400u before the aliasing fix
laser beam is drawn along the aim                       True   beam=-47.0° aim=-47.0° (Δ0.00°) active=true
shot heading never changes                              True   drift 0.000° while the aim moved 162.0° (shot 160.3° → 160.3°, settled=true, fresh=true)
shot heading matches aim at rest                        True   error 0.000° with a still cursor (fresh=true, age=0.100s, aim drift between the shot and the probe 0.000°)
crosshair tracks the mouse                              True   play: 1.00 px, visible=true; title: 0.62 px, visible=true
audio mix and the OST track                             True   sfx=0.8500000238418579 laser=0.7647058823529412 effective=0.6500; title: loop playing=true; play: full playing=true
the pause screen has three volume controls              True   paused=PAUSED resumed=PLAYING; before 90%/85%/80% → after 90%/85%/80% → 95%; stored={"music":0.9,"sfx":0.85,"master":0.8}
the audio buses run at the levels the player set        True   bgm=0.9500 (level 0.9500000000000001) sfx=0.8500 master=0.8000
playfield is not black                                  True   {"litRatio":0.135,"info":"30 fps · frame 546 · post off"}
no page errors                                          True
the volume mix survives a reload                        True   musicVolume=0.9500000000000001
```

### Playtest — 0 errores, 0 warnings
`node tools/playtest.mjs "http://localhost:4173/?capture=1" playtest-fw`
```
errors: 0
warnings: 0
litPixelRatio: 0.998  meanLuma: 35.2
```
Capturas: `01-title.png` … `07-paused.png` (la pausa con las tres filas de
volumen) … `10-final.png`.

### `npm run single` + `npm run verify`
```
single-file build -> F:\AI\MM\void-hunter-3d\void-hunter-3d.html
  9293 KB · 0 external references
single exit=0

archivo      9293 KB
<script>     1
<style>      2
<link>       1 (inline)
externos     0

OK — autocontenido
verify exit=0
```
**Tamaño exacto del HTML: `9 516 331` bytes** (`Get-Item .\void-hunter-3d.html` → `9516331`).

### Comprobación de la ventana baja (1280×400) — FW7
Script temporal (ya movido a `.superpowers/trash/_trash_tmp-pause-capture.mjs`):
`newPage({ viewport: { width: 1280, height: 400 } })` → pausa → captura y
medición del DOM.

**1280×400** (captura: `pause-capture-out/pause-1280x400.png`)
```
viewport            1280 × 400
filas de volumen    top 187.0 → bottom 224.6   (3 filas, h = 11.3 px cada una)
hints               top 231.3 → bottom 236.4
prompt              top 241.7 → bottom 249.4
rowsInside          true
hintsInside         true
promptInside        true
screenInside        true
scrollOverflow      scrollH 398 = clientH 398 → overflows: false
```
**1280×900** (captura: `pause-capture-out/pause-1280x900.png`)
```
viewport            1280 × 900
filas de volumen    top 449.8 → bottom 527.3   (3 filas, h = 23.2 px cada una)
hints               top 542.5 → bottom 554.0
prompt              top 566.1 → bottom 583.5
rowsInside          true
hintsInside         true
promptInside        true
scrollOverflow      scrollH 898 = clientH 898 → overflows: false
```
Las tres filas, los hints y el prompt entran en el cuadro en las dos ventanas, y
a 400 px el media query achica las filas (11.3 px contra 23.2 px) y oculta el
lede.

### `progress.log`
```
task 4 volume check + readme + final verification complete, 2026-10-25T21:40:37
final fix wave (pause volume controls, FW1-FW11) complete, 2026-10-25T22:40:12
```
(El `progress.log` es UTF-16LE con BOM; la línea se agregó con
`Add-Content -Encoding Unicode` para no romper el encoding.)

---

## Desviaciones del brief (2, ambas en el harness)

### 1. FW4b — el guard `before.shotDeg !== null` del `restErr` (tools/aim-check.mjs:424-432)
El brief pedía:
```js
shotA && before && shotA.shotDeg !== null && before.shotDeg !== null ? … : Infinity
```
**Ese guard es insatisfacible**: en el instante de la lectura `before` no hay
ninguna bala propia en vuelo — las últimas del barrido anterior expiraron hace
1.6 s (la vida de la bala del jugador) — así que `before.shotDeg` es `null` y el
`restErr` daba `Infinity` siempre. Se comprobó en la página: `before.shotDeg` =
`null`, `friendlyShots` = 0.

Se sustituyó por el guard sobre los campos que la comparación **usa**:
`Number.isFinite(before.aimX) && Number.isFinite(before.aimY)` — que es
exactamente lo que el propio brief sugiere ("si `before` viniera sin `aimY`/`aimX`,
leelos con una lectura nueva"). La comparación en sí es la del brief: el rumbo de
la bala contra `aimVecDeg(before)`.

### 2. FW2c — el número del bus de música (tools/aim-check.mjs:590-610)
El brief pedía `|bgmBusGain - 0.9| < 0.01`, pero **el nivel de la música en ese
punto es 0.95**, no 0.9: el bloque de FW1 (el mismo brief) deja la música un paso
arriba a propósito ("leave the music one step up so the reload below proves the
mix is persisted"), y el check de FW1 asserta `near(mix2.musicVolume, 0.95)`.
El bus de música sigue al nivel (`startBgm()` lo rampa a `this.musicLevel`), así
que con 0.9 hardcodeado el check era imposible de Satisfacer.

Se comparó la ganancia aplicada contra **el nivel que el jugador dejó** — que es
literalmente el nombre del check ("the audio buses run at the levels the player
set") — y se Conservaron los números del brief para las dos filas que sí están en
su default:
```js
Math.abs(gainMix.bgmBusGain - gainMix.musicVolume) < 0.01 &&
Math.abs(gainMix.sfxBusGain - gainMix.sfxVolume) < 0.01 &&
Math.abs(gainMix.masterGain - gainMix.masterVolume) < 0.01 &&
Math.abs(gainMix.sfxBusGain - 0.85) < 0.01 &&
Math.abs(gainMix.masterGain - 0.8) < 0.01
```
El contrato "abrir el juego no cambia nada" sigue verificado: los defaults
(0.9 / 0.85 / 0.8) los asserta el check de volúmenes (`mix0`) y, al ser la
ganancia igual al nivel, también llegan a los altavoces.

La fila del README (FW10) se escribió con la misma honestidad: la ganancia de
cada bus es el nivel que el jugador dejó, y 0.9 / 0.85 / 0.8 con el mix por
defecto.

### Nota aparte (no es una desviación): el guard del hitstop
El brief pedía `a.hitstop === 0`, pero el `World` cuenta el hitstop **hacia abajo
pasando el cero** (`this.hitstop -= dtRaw` mientras es positivo) y nunca lo
restaura: después del primer freeze queda en un número negativo pequeño
(`-0.001666666666666667`, medido). `=== 0` era insatisfacible y el settle nunca
daba por accomplished. Se usó `a.hitstop <= 0`, que es exactamente "no hay freeze
activo" (el `World` sólo congela mientras `hitstop > 0`). Ninguna tolerancia se
tocó.

---

## El diagnóstico del flake (por qué el ángulo no era reposo)

Con `VH_DEBUG_SETTLE=1` el settle imprime una línea por muestra. Antes del fix:
```
SETTLE #0  speed=10.313 aimDeg=152.63 hitstop=-0.001666666666666667 slowmoFactor=1 quiet=false
SETTLE #16 speed=9.714  aimDeg=125.66 …                                    quiet=false
SETTLE #26 speed=3.007  aimDeg=70.44  …                                    quiet=false
SETTLE #44 speed=0.322  aimDeg=70.44  …                                    quiet=false
SETTLE #58 speed=0.063  aimDeg=70.44  …                                    quiet=false
SETTLE #79 speed=0.052  aimDeg=70.44  …                                    quiet=false
```
El ángulo se congela en 70.44° en la muestra #26, con la nave todavía a 3 u/s:
eso es el aim **retenido por el deadzone**, no reposo. La velocidad sí decae
hasta 0.011 (la precondición física se cumple); lo que impedía el settle era el
contador de hitstop en negativo. Con las dos precondiciones (física + ángulo
estable) el settle cierra en la muestra #48 (~5.8 s) y el `restErr` da **0.000°**
en las tres corridas.

---

## Assumptions
- El puerto del preview fue **4173** (estaba libre; el usuario tiene otro
  proyecto en 4173 a veces).
- El check `the audio buses run at the levels the player set` compara contra el
  nivel vigente en vez del 0.9 hardcodeado, por la incoherencia interna del
  brief descrita arriba. Si el revisor prefiere el 0.9 literal, hay que mover la
  lectura del bus a antes del "+1" de música (o leerla antes de reanudar).
- La fila del README se redactó en consecuencia; si se restaura el 0.9 literal
  en el check, la fila vuelve a su texto original.
- El settle se quedó con un presupuesto de **120** muestras (el brief decía 80):
  con 80 quedaba un margen de ~40 % sobre las ~48 muestras que hacen falta
  desde la posición de partida del harness. Es un presupuesto de espera, no una
  tolerancia.

## Blockers / remaining risks
- **Riesgo residual en `shot heading never changes` (preexistente, fuera de
  scope):** si la bala dispara hacia un enemigo, puede morir antes de la segunda
  lectura y el check queda con `drift n/a`. Pasó 1 vez en 4 corridas durante el
  diagnóstico (siempre con la nave todavía en movimiento). Con la precondición
  de reposo no se reprodujo en 4 corridas seguidas, pero el modo de fallo sigue
  siendo posible: es un check que depende de que la bala no muera.
- La línea `VH_DEBUG_SETTLE=1` quedó en el harness. Cuesta cero en producción
  (una lectura de `process.env` por muestra) y es la herramienta que cerró este
  flake; si el revisor la quiere fuera, son cuatro líneas.
- El `preventDefault()` de `' '` y `'Tab'` sigue en `src/core/Input.ts:68-72`
  (fuera de scope): la pausa sigue siendo **sólo de mouse** para los botones de
  volumen. El spec ya no promete lo contrario (FW8).
- `src/ui/Hud.ts:652-656` mantiene los defaults 90 / 85 / 80 duplicados a mano
  en `mkVolumeRows()`. No se tocaron (FW6a sólo pedía renombrar la variable),
  pero son un segundo lugar donde el default puede quedar viejo.
- El servidor `vite preview` (4173) se cerró al terminar.

---

## Fix wave round 2

Los 4 puntos de la re-revisión, todos aplicados. **Ninguna tolerancia del harness
se tocó**: siguen intactas la de 1° del `restErr`, la de 0.5° del drift, la de
3.5u del `ship settles on the cursor`, la de 20° del morro y la de 3 px del
crosshair.

### R1 — el media query de ventana baja era CSS inerte (MEDIA)
**Archivo:** `src/ui/hud.css`.

- `src/ui/hud.css:691-712` — el bloque `@media (max-height: 420px)` se movió
  **entero** al final del archivo, después de las reglas base. Su contenido no
  cambió (sólo se agregó un comentario que explica por qué vive ahí).
- `src/ui/hud.css:635-689` — las reglas base de `.vh-hud__vols` (635),
  `.vh-hud__vol` (643), `.vh-hud__vol-label` (653), `.vh-hud__vol-btn` (660) y
  `.vh-hud__vol-val` (683) quedan **antes** del media query (698), así que ahora
  sí mandan las reglas de ventana baja: antes, al tener la misma especificidad,
  ganaba la última escrita y el media query no se aplicaba nunca.

Verificación de posición (`Select-String` sobre `src/ui/hud.css`):
```
 510: .vh-hud__lede { … }
 513: .vh-hud__legend {
 600: @media (prefers-reduced-motion: reduce) {
 635: .vh-hud__vols {
 643: .vh-hud__vol {
 653: .vh-hud__vol-label {
 660: .vh-hud__vol-btn {
 683: .vh-hud__vol-val {
 698: @media (max-height: 420px) {
```

Evidencia de que el media query ahora **está vivo** (capturas de la pausa,
`pause-capture-out/pause-1280x400-r2.png` y `pause-capture-out/pause-1280x900-r2.png`):
la altura de cada fila de volumen a 1280×400 **cambió de 11.3 px a 8.7 px** — eso
es la regla `.vh-hud__vol { padding: 0.2cqw 1cqw }` del media query aplicándose
por fin. Y las tres filas, los hints y el prompt siguen dentro del cuadro:
```
1280x400 --- rowsInside=true hintsInside=true promptInside=true overflows=false
             filas: h = 8.7 px (antes 11.3 px)   hints: 5.1 px   prompt: 7.7 px
1280x900 --- rowsInside=true hintsInside=true promptInside=true overflows=false
             filas: h = 23.2 px (el media query no aplica a 900 px de alto)
```

### R2 — el harness ahora prueba que EFECTOS y MASTER mueven algo
**Archivo:** `tools/aim-check.mjs`.

- `tools/aim-check.mjs:526-536` — el loop de la ida y la vuelta guarda el valor
  **intermedio** de cada fila:
  ```js
  const up = {};
  for (const key of ['music', 'sfx', 'master']) {
    await clickVol(key, '1');
    await sleep(250);
    up[key] = (await readVol())[key];
    await clickVol(key, '-1');
    await sleep(250);
  }
  ```
- `tools/aim-check.mjs:566-568` — el cuerpo del check asserta el intermedio:
  `up.music === '95%' && up.sfx === '90%' && up.master === '85%'`. Con los dos
  botones de EFECTOS (o de MASTER) muertos, la ida y la vuelta dejaría 85% (o
  80%) y el check se caería.
- `tools/aim-check.mjs:587-589` — el detalle muestra los intermedios:
  `up ${up.music}/${up.sfx}/${up.master} → after ${vol1…} → ${vol2.music}`.

Salida real (las tres corridas de `http://` y la de `file://`):
```
the pause screen has three volume controls   True   paused=PAUSED resumed=PLAYING;
  up 95%/90%/85% → after 90%/85%/80% → 95%; stored={"music":0.9,"sfx":0.85,"master":0.8}
```

### R3 — el check del reload prueba que la página se recargó
**Archivo:** `tools/aim-check.mjs`.

- `tools/aim-check.mjs:630-650` — antes de recargar se marca la página
  (`window.__vhReloadMarker = 1`) y después del reload se asserta que el marcador
  **desapareció**:
  ```js
  const markerGone = await page.evaluate(() => window.__vhReloadMarker === undefined);
  check(
    'the volume mix survives a reload',
    !!afterReload && Math.abs(afterReload.musicVolume - 0.95) < 1e-6 && markerGone,
    afterReload ? `musicVolume=${afterReload.musicVolume} reloaded=${markerGone}` : 'no audio probe',
  );
  ```
  Sin el marcador, un `page.reload()` fallido en silencio leería el valor en
  memoria (0.95) y el check pasaría sin probar nada.
- Salida real: `the volume mix survives a reload  True  musicVolume=0.9500000000000001 reloaded=true`.

### R4 — el spec describe el harness que existe
**Archivo:** `docs/superpowers/specs/2026-10-25-pause-volume-controls-design.md`.

- `…design.md:207-230` — el §6.1 se reescribió de punta a punta para describir lo
  que el harness hace hoy: los seis botones **con el valor intermedio** (95% /
  90% / 85%), la lectura del `localStorage` **antes** del `[+]` de música (en
  0.9 / 0.85 / 0.8), el 0.95 persistido(assertado por el check del reload y no
  por el de los volúmenes), las dos fases, las ganancias aplicadas y el reload
  **con el marcador**.
- `…design.md:213-216` — el punto 5 ya no afirma un assert de
  `localStorage = 0.95` que el harness no hace.
- `…design.md:226-228` — el punto 8 menciona el marcador.
- `…design.md:230` — "12 → 15" en el §6.1.
- `…design.md:267` — la tabla del §8: "el check nuevo (12 → 13)" → **"los checks
  nuevos (12 → 15)"**.

### Validación del round 2

`npx tsc --noEmit` → `tsc exit=0`, sin output.
`npx vite build` → `✓ built in 1.87s`, `build exit=0`.
`node --check tools/aim-check.mjs` → `exit=0`.

**aim-check — TRES corridas seguidas en `http://localhost:4173/?capture=1`**

| Corrida | Resultado | Fila de volúmenes | Fila del reload |
|---|---|---|---|
| 1 | **15/15** | `up 95%/90%/85% → after 90%/85%/80% → 95%` | `musicVolume=0.9500000000000001 reloaded=true` |
| 2 | **15/15** | `up 95%/90%/85% → after 90%/85%/80% → 95%` | `musicVolume=0.9500000000000001 reloaded=true` |
| 3 | **15/15** | `up 95%/90%/85% → after 90%/85%/80% → 95%` | `musicVolume=0.9500000000000001 reloaded=true` |

Las dos filas de heading (el flake que cerró el round 1) siguen limpias en las tres:
```
shot heading never changes        True   drift 0.000° while the aim moved 161.8° (shot 160.8° → 160.8°, settled=true, fresh=true)
shot heading matches aim at rest  True   error 0.000° with a still cursor (fresh=true, age=0.100s, aim drift between the shot and the probe 0.000°)
```

**aim-check contra `file://`** — `file:///F:/AI/MM/void-hunter-3d/void-hunter-3d.html` → **15/15**
```
the pause screen has three volume controls  True   paused=PAUSED resumed=PLAYING; up 95%/90%/85% → after 90%/85%/80% → 95%; stored={"music":0.9,"sfx":0.85,"master":0.8}
the audio buses run at the levels the player set  True   bgm=0.9500 (level 0.9500000000000001) sfx=0.8500 master=0.8000
the volume mix survives a reload  True   musicVolume=0.9500000000000001 reloaded=true
```

**`npm run single` + `npm run verify`**
```
single-file build -> F:\AI\MM\void-hunter-3d\void-hunter-3d.html
  9293 KB · 0 external references
single exit=0

archivo      9293 KB
<script>     1
<style>      2
<link>       1 (inline)
externos     0

OK — autocontenido
verify exit=0
```
**Tamaño exacto del HTML: `9 516 331` bytes** (sin cambios respecto del round 1: el
CSS pesa lo mismo, cambió de posición dentro del archivo).

### Assumptions del round 2
- El detalle de la fila de volúmenes usa el texto literal del brief (que reemplaza
  `before …` por `up …`); los defaults iniciales (`vol0`) se siguen assertando en
  el cuerpo del check, sólo dejaron de estar en el texto del detalle.
- El directorio `aimcheck-wave2-single/` ya existía de una wave anterior (con un
  `report.json` viejo de 12 checks); la corrida de esta wave lo sobrescribió con
  sus 15 filas. Los tres `aimcheck-wave2-run{1,2,3}/` son nuevos.

### Blockers / remaining risks del round 2
- El riesgo residual del round 1 sigue vigente: `shot heading never changes` puede
  dar `drift n/a` si la bala muere contra un enemigo entre las dos lecturas. No
  se reprodujo en las 3 corridas de esta wave ni en la de `file://`.
- Con R1, el media query de ventana baja **recién ahora** hace efecto: el encaje
  en 1280×400 se verificó de nuevo (capturas `-r2`) y sigue entrando entero, pero
  es la primera vez que ese bloque de CSS está activo de verdad — si algún
  navegador lo aplicara con resultados distintos, aparecería recién ahora.
