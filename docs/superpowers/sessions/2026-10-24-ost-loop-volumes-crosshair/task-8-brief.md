# Task 8 — Verificación final + README + HTML single-file

**Contexto:** `brief-00-common.md` (leelo primero). Última task: se verifica todo
junto, se regenera el HTML autocontenido que el usuario abre con doble clic, y se
actualiza el README para que describa el juego como está ahora.

**Scope:** `README.md`, `void-hunter-3d.html` (regenerado), `docs/superpowers/progress.log`.
**Fuera de scope:** `src/` (no se toca código en esta task — si algo falla, se arregla
en una task aparte y se vuelve acá).

---

## Step 1 — Verificación completa sobre el preview

1. Comprobá el puerto 4173; si está ocupado usá 4174.
2. Arrancá `npx vite preview --port <PUERTO>` en background.
3. Corré, en este orden:

```powershell
Set-Location 'F:\AI\MM\void-hunter-3d'
npx tsc --noEmit
npx vite build
node tools/aim-check.mjs "http://localhost:<PUERTO>/?capture=1" aimcheck-final
node tools/playtest.mjs "http://localhost:<PUERTO>/?capture=1" playtest-final
```

**Criterios de aceptación:**

- `npx tsc --noEmit`: 0 errores, sin output.
- `npx vite build`: 0 errores.
- `aim-check`: **12/12 checks passed**.
- `playtest`: **0 errores, 0 warnings** en consola.

Si algo falla: **no sigas al Step 2** — diagnosticá y reportá `BLOCKED` o
`DONE_WITH_CONCERNS` con la evidencia. No tapes un fallo ajustando tolerancias.

---

## Step 2 — Regenerar el HTML single-file y verificarlo

```powershell
Set-Location 'F:\AI\MM\void-hunter-3d'
npm run single
npm run verify
```

**Criterios de aceptación:**

- `npm run single` termina sin errores y regenera `void-hunter-3d.html`.
- `npm run verify` dice que el HTML quedó autocontenido (un solo `<script>`, cero
  `<link>` a archivos del disco, cero referencias externas).
- Anotá el **tamaño exacto en bytes** del HTML generado: lo necesita el README
  (Step 4d).
- El HTML tiene que pesar bastante más que antes (lleva el Opus inlineado): esperá
  ~9 MB, no ~700 KB.

Después verificá que el archivo funciona **desde el disco**, sin servidor:

```powershell
node tools/aim-check.mjs "file:///F:/AI/MM/void-hunter-3d/void-hunter-3d.html" aimcheck-single
```

**Criterio:** **12/12 checks passed** también contra `file://`. Esto es lo que
comprueba el usuario con doble clic.

Cerrá el servidor `vite preview` cuando termines.

---

## Step 3 — Corregir el README: lo que cambió de verdad

El README describe el juego. Hoy describe un juego que ya no es este: el aim tiene
suavizado, la cámara está en 46, los menús suenan sintetizado y el check del harness
"shots leave along the nose" ya no existe.

### 3a. Sección "Tamaño" (línea ~26)

Hoy dice:

```
demás —geometría, shaders, SFX, música de título/victoria/game-over— sigue
siendo procedural.
```

Reemplazá por:

```
demás —geometría, shaders, SFX— sigue siendo procedural. La música de
título/victoria/game-over es un loop de 24 s de esa misma grabación.
```

### 3b. Tabla "Qué cambió respecto del original" (línea ~81), fila Audio

Hoy dice:

```
| Audio | 24 SFX + 2 BGM WAV | 31 SFX chiptune sintetizados en vivo + **OST grabado en Opus** en gameplay/boss (embebido) + BGM de 4 canales sintetizado en título/victory/game-over |
```

Reemplazá por:

```
| Audio | 24 SFX + 2 BGM WAV | 31 SFX chiptune sintetizados en vivo + **OST grabado en Opus** (embebido): la pista completa de 6:02 en gameplay/boss, y un **loop de 24 s** de la misma canción en título/victoria/game-over |
```

### 3c. Sección "Controles" (línea ~96)

La fila de apuntar:

```
| **Apuntar** | El mouse — la punta de la nave sigue al cursor |
```

Reemplazá por:

```
| **Apuntar** | El mouse — la punta de la nave sigue al cursor, sin suavizado: pega en el mismo frame |
```

Y agregá una fila nueva **después** de la del Láser:

```
| Mira | Automática — reticle rojo en el punto del puntero (el cursor del sistema se oculta) |
```

### 3d. Sección "Puntería" (línea ~122)

La tabla tiene esta fila:

```
| Morro de la nave | `aimDeg` directo, con suavizado exponencial (τ ≈ 0.08 s) |
```

Reemplazá por:

```
| Morro de la nave | `aimDeg` directo, **sin suavizado**: la nariz pega al cursor en el mismo frame |
```

Y agregá una fila nueva al final de esa tabla:

```
| Disparos | Salen con el vector del aim en el instante del disparo y **no lo corrigen**: el proyectil mantiene su rumbo |
```

Después del párrafo que empieza con "Dentro de `PLAYER_AIM_DEADZONE` la puntería se
congela", agregá este párrafo nuevo:

```
El morro se mueve con el puntero, pero **el proyectil no**: su velocidad se escribe
una sola vez, al dispararse. Si movés el mouse después de disparar, la bala sigue
yendo donde apuntabas. El misil (`M`) sí es teledirigido — para eso es un misil.
```

### 3e. Sección "Encuadre" (línea ~134)

Hoy dice:

```
`CAMERA_DISTANCE` (46) y `CAMERA_FOV` (42) definen el encuadre: la altura
visible en el plano de juego es `2 * d * tan(fov/2)` ≈ 35 unidades, o sea el
playfield de 30 entero con aire. Todo se ve a 34/46 de su tamaño anterior —
las naves dejan de comerse el cuadro. El dolly de boss se suma a eso.
```

`CAMERA_DISTANCE` hoy es **60** (verificalo en `src/core/settings.ts`). Reemplazá por:

```
`CAMERA_DISTANCE` (60) y `CAMERA_FOV` (42) definen el encuadre: la altura
visible en el plano de juego es `2 * d * tan(fov/2)` ≈ 46 unidades, o sea el
playfield de 30 entero con aire. El encuadre vuelve al del original 2D —las
naves dejan de comerse el cuadro— y el dolly de boss se suma a eso.
```

> Si al verificar la fórmula te da un número distinto de 46, usá el que te dé la
> cuenta y anotá la discrepancia en el reporte. No copies el 46 a ciegas.

### 3f. Sección "Verificación" — la tabla de checks (línea ~203)

Hoy tiene una fila:

```
| `shots leave along the nose` | la dirección del disparo más nuevo contra `atan2(aimY, aimX)` |
```

Borrala y poné estas cuatro en su lugar:

```
| `shot heading never changes` | el rumbo de una bala no se mueve aunque el aim gire 90° después del disparo |
| `shot heading matches aim at rest` | con el cursor quieto, el rumbo del disparo es `atan2(aimY, aimX)` |
| `crosshair tracks the mouse` | el reticle 3D está a menos de 3 px del puntero |
| `audio mix gains` | bus de SFX en 0.85 y escala del laser en 0.8 (efectivo 0.68) |
```

Y el párrafo que empieza con "Los últimos dos son guards de regresión de bugs…"
(referido a la proyección del puntero y el haz del láser) dejalo como está: sigue
siendo cierto.

### 3g. Sección "Notas de implementación" — tres notas nuevas

Agregá al final de la sección (después de la nota del OST, antes de la de las
explosiones), tres notas nuevas con estos títulos y contenido:

**Por qué los menús suenan un loop de 24 s y no una pista entera.** La pista completa
son 6:02. En el título no la vas a escuchar entera, y hacer entrar 6 minutos de música
en un menú es hacer que el jugador espere. El loop toma los **primeros 24 s** de la
misma grabación y los repite: la costura de 24 s no es continua en fase, así que los
extremos llevan un fade de 30 ms (`SEAM_FADE_S`) — sin ese fade el empalme se oye como
un clic. Los dos buffers salen del **mismo decode**: el de 24 s es una copia recortada
del grande, no un segundo `decodeAudioData`. Los patrones sintetizados quedan como
fallback para los navegadores que no pueden decodificar Opus (Safari < 15.4).

**Por qué el bus de SFX baja y el laser baja todavía más.** `SFX_BUS_GAIN` (0.85) baja
un 15% **todo** el bus de efectos, así la OST grabada no compite con las explosiones.
El laser (click derecho) lleva además `LASER_GAIN_SCALE` (0.8), o sea un 20% más
sólo sobre su voz: el total es `0.85 × 0.8 = 0.68`, un 35% más bajo que antes. El
scale va en la **ganancia de la voz**, no en el bus, porque el bus ya lo aplica: si
fuera al revés, el laser bajaría dos veces.

**Por qué la mira es un sprite y no un objeto del mundo.** La mira es un `THREE.Sprite`
con una textura dibujada a runtime en un canvas (el proyecto no tiene assets de
imagen): siempre mira a la cámara sin una línea de rotación, y `depthTest: false` la
deja encima de las naves. Va 0.4 unidades delante del plano de juego, y por eso el
check del harness la compara con 3 px de tolerancia y no 1. El cursor del sistema se
oculta mientras el puntero está sobre la página: la mira 3D es el indicador, y
`pointerleave` lo apaga cuando el puntero sale de la ventana.

### 3h. Sección "Tamaño" — el número de archivos

El README dice "**1.2 MB · 39 archivos + el OST.**" y "los 29 archivos de `src/`".
Con la task nueva (`src/render/Crosshair.ts`) el conteo cambia. **Contá los archivos
de verdad** (`Get-ChildItem src -Recurse -File | Measure-Object` y
`Get-ChildItem -File -Recurse -Exclude node_modules,dist ...`) y actualizá los números
para que sean ciertos. Si el conteo no cambia de 39/29, dejalos como están.

### 3i. Sección "Para jugar" — el tamaño del HTML

Dice "Ese archivo son **9.3 MB**". Verificá contra el tamaño real que mediste en el
Step 2 y actualizá el número si cambió. Los **bytes exactos** van en el reporte.

---

## Step 4 — Registrar el progreso

```powershell
Add-Content -Encoding UTF8 -Path 'F:\AI\MM\void-hunter-3d\docs\superpowers\progress.log' -Value "task 8 final verification + readme + single html complete, $(Get-Date -Format s)"
```

---

## Reporte

Escribí el reporte completo en
`F:\AI\MM\void-hunter-3d\.superpowers\sdd\2026-10-24-ost-loop-volumes-crosshair\task-8-report.md`
con la estructura del brief-00.

El reporte tiene que incluir, de forma literal:

- la salida del `aim-check` (12/12) sobre `http://` **y** sobre `file://`;
- la salida del `playtest` (0 errores / 0 warnings);
- la salida de `npm run verify`;
- el **tamaño exacto en bytes** de `void-hunter-3d.html`;
- la lista de secciones del README que tocaste y qué cambiaste en cada una.

En el chat devolvé SOLO: status, resumen de una línea de los tests, y concerns.

**Criterio de "done":** tsc limpio, build limpio, aim-check 12/12 en `http://` y en
`file://`, playtest sin errores ni warnings, `npm run verify` OK, README actualizado y
HTML single-file regenerado.
