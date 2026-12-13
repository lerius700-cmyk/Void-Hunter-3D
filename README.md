# VOID HUNTER — 3D (Three.js)

Reescritura del shmup vertical **VOID HUNTER** en Three.js, con pulido gráfico,
lineado/bordeado cel-shading, y un sistema de partículas y animaciones muy por
encima del original en pygame.

## Proyecto standalone

Esta carpeta es un **proyecto independiente y autónomo**, hermano del juego en
pygame — no un módulo suyo. No comparte código ni dependencias con el
original: no toca `src/`, `tests/` ni `Assets/` de Void Hunter en pygame, que
sigue intacto.

Es totalmente **portable**: no hay ni una ruta absoluta en el código, la
configuración ni los scripts. Copiá la carpeta a donde quieras y funciona.

## Documentación del proyecto

| Archivo | Qué es |
|---|---|
| [`CLAUDE.md`](CLAUDE.md) | **el mapa**: qué es el proyecto, cómo se trabaja en él y las reglas que no se negocian (LF, PowerShell only, el borrado bloqueado, la gate de 20 checks) |
| [`CONTEXT.md`](CONTEXT.md) | **el switch**: a qué archivo ir según lo que tengas que tocar, y la última sesión |
| [`docs/superpowers/`](docs/superpowers/) | el historial: los specs, los planes y los ledgers de cada sesión (qué se decidió y por qué) |
| [`docs/audit/`](docs/audit/) | las auditorías de estructura |

Este proyecto **es un repo git** desde el 2026-12-13, publicado en GitHub:

```bash
git clone https://github.com/lerius700-cmyk/Void-Hunter-3D.git
cd Void-Hunter-3D
npm install
```

Rama `main`, remoto `origin`. El repo trae el código, los harnesses, la
documentación y **el juego listo para jugar** (`void-hunter-3d.html`, 9,5 MB
autocontenido) más el OPUS de la OST. El WAV master (99,4 MB) queda fuera por
`.gitignore`: se regenera con `node tools/encode-ost.mjs`.

El registro de cada decisión sigue siendo doble: el **diff** lo guarda el
commit de git, y la **historia** la cuentan `docs/superpowers/progress.log`
(append-only) y los ledgers por plan (`docs/superpowers/sessions/<plan>/progress.md`).

## Tamaño

**0.63 MB · 47 archivos + el OST + el HTML compilado.** Es deliberadamente chico:
`node_modules/` y `dist/` no están (se regeneran con `npm install`) y tampoco
están las capturas de los playtests. Lo único que no se regenera nunca son los
33 archivos de `src/` y el `void-hunter-3d.html` compilado.

El único asset binario del proyecto es el OST: `OST/breathe-rave.opus` (6.3 MB),
que se regenera con `node tools/encode-ost.mjs` desde el WAV maestro. Todo lo
demás —geometría, shaders, SFX— sigue siendo procedural. La música de
título/victoria/game-over es un loop de 24 s de esa misma grabación.

El master `.wav` (99,4 MB) **no se versiona**: se regenera con
`node tools/encode-ost.mjs`. El `.opus` de 6,27 MB sí, porque el build lo embebe.

Las corridas de verificación escriben en `artifacts/` (gitignoreado). Los
`report.json` se conservan siempre; las capturas, sólo de la última corrida de cada
tipo: `node tools/prune-artifacts.mjs --apply` las poda.

---

## Correrlo

### Para jugar

Doble clic en **`void-hunter-3d.html`**. Nada más.

Ese archivo son **9.1 MB** con las tres librerías, los shaders, el audio, el HUD
y la banda sonora embebidos. No necesita Node, ni npm, ni servidor, ni internet,
ni instalación. Copiá ese `.html` a una USB o mandalo por mail y funciona en
cualquier Windows/Mac/Linux con un navegador y WebGL 2.

El crecimiento de 717 KB a 9.1 MB es el OST: el Opus viaja como `data:` URI
dentro del bundle (Vite lo inlinea porque `assetsInlineLimit` está en 12 MB,
que es el presupuesto del Opus inlineado y no una política de "todo entra"),
y base64 lo infla 4/3.

### Para desarrollar

Sólo hace falta si vas a tocar el código. `node_modules/` no está en la
carpeta, así que la primera vez:

```bash
npm install          # ~96 MB, descarga 18 paquetes
npm run dev          # http://localhost:5173
npm run single       # regenera void-hunter-3d.html
npm run verify       # confirma que el HTML quedó autocontenido
```

`npm run single` corre el build de vite en modo IIFE (un solo chunk, sin
módulos ES) y después dobla el CSS y el JS adentro del HTML. El modo IIFE
existe porque los navegadores rechazan módulos ES sobre `file://`.

`npm run verify` es un chequeo barato: confirma que el HTML tiene un solo
`<script>`, cero `<link>` y cero referencias a archivos del disco. Si algún día
alguien mete una fuente o una textura, salta ahí en vez de romperse en blanco en
otra máquina.

Requisito de ejecución: **WebGL 2**. Si falta, la pantalla de error fatal lo
dice claro.

---

## Qué cambió respecto del original

| | Original (pygame) | 3D (Three.js) |
|---|---|---|
| Render | Surface 2D 320×480 | Escena 3D con cámara en perspectiva, playfield 20×30 unidades |
| Shading | Sin luces (todo plano) | Cel shader de 3 bandas + rim fresnel + specular anime |
| Bordeado | Ninguno | **Casco invertido** con normales soldadas (grosor constante en px) |
| Geometría | Sprites PNG | **100% procedural** — 5 naves, 10 enemigos, 4 bosses, powerups |
| Partículas | ~1.500 sprites | **~20.000 partículas GPU** con posición analítica en el vertex shader |
| Audio | 24 SFX + 2 BGM WAV | 31 SFX chiptune sintetizados en vivo + **OST grabado en Opus** (embebido): la pista completa de 6:02 en gameplay/boss, y un **loop de 24 s** de la misma canción en título/victoria/game-over |
| HUD | Dibujo sobre la surface | DOM/CSS superpuesto, medido con `ResizeObserver` |
| Targets | 120 FPS | 120 Hz fixed timestep, degradación automática de calidad |

El **balance numérico es el original**: todos los valores vienen de
`src/core/settings.py` portados a `src/core/settings.ts` vía `px()`, así que las
distanzas, velocidades, puntajes y el trauma de cámara se sienten iguales.

---

## Controles

| Acción | Tecla / input |
|---|---|
| Mover nave | Mouse (o `WASD` / flechas) |
| **Apuntar** | El mouse — la punta de la nave sigue al cursor, sin suavizado: pega en el mismo frame |
| Disparar | Click izquierdo (mantener) — sale por la punta, no siempre recto arriba |
| Láser | Click derecho (mantener) — el haz también sigue la puntería |
| Volumen | En la pantalla de pausa: `−` / `+` sobre MÚSICA, EFECTOS y MASTER (se guardan) |
| Mira | Automática — reticle rojo en el punto del puntero (el cursor del sistema se oculta **mientras se vuela**) |
| **DASH** | `Shift` — toque corto (< 0.28 s) |
| **PROPULSION** | `Shift` — mantener > 0.28 s. Comparte calor con el dash |
| Misil | `M` |
| Bomba | `B` o `Espacio` |
| Pausa | `P` o `Esc` |
| Empezar / reintentar | `Enter` |
| Cambiar nave | `1` – `5` (arwing, vulcan, lance, wraith, titan) |
| Cambiar tema | `C` |
| Toggle post-FX | `F` |
| Mute | `Ctrl` + `M` |

Dash y propulsion comparten la misma barra de calor: encadenarlos la satura y
bloquea la función hasta que baja de `PLAYER_DASH_HEAT_RESUME_THRESHOLD`.

### Puntería

La puntería es un **ángulo**, no un offset: `aimDeg` es la rotación Z que
lleva el morro (los cascos se autoran con la nariz en +Y) hasta el cursor, y
`aimX`/`aimY` son ese mismo vector unitario. Todo lo que dispara lee ese
vector, así que la nave, el plasma y el láser no pueden desincronizarse:

| Consumidor | Cómo sigue la puntería |
|---|---|
| Morro de la nave | `aimDeg` directo, **sin suavizado**: la nariz pega al cursor en el mismo frame |
| Plasma | Patrón por tier rotado por `(aimX, aimY)`; conserva el abanico |
| Láser | Haz rotado igual + test de rayo (`along`/`across`) en vez de columna vertical |
| Bank | Se atenúa a `PLAYER_BANK_LEAN_MIN` cuando la nave apunta de lado |
| Disparos | Salen con el vector del aim en el instante del disparo y **no lo corrigen**: el proyectil mantiene su rumbo |

Dentro de `PLAYER_AIM_DEADZONE` la puntería se congela: sin esa zona muerta,
un cursor quieto sobre el casco hace temblar la nave y dispersa los disparos.
El ángulo se envuelve a (-180, 180] con `wrapDeg` para que no derive en
sesiones largas.

El morro se mueve con el puntero, pero **el proyectil no**: su velocidad se escribe
una sola vez, al dispararse. Si movés el mouse después de disparar, la bala sigue
yendo donde apuntabas. El misil (`M`) sí es teledirigido — para eso es un misil.

### Encuadre

`CAMERA_DISTANCE` (60) y `CAMERA_FOV` (42) definen el encuadre: la altura
visible en el plano de juego es `2 * d * tan(fov/2)` ≈ 46 unidades, o sea el
playfield de 30 entero con aire. El encuadre vuelve al del original 2D —las
naves dejan de comerse el cuadro— y el dolly de boss se suma a eso.

`BACKDROP_COVERAGE` se deriva de la distancia: las sheets de nebulosa y el
spread de estrellas están autoradas en unidades de mundo y sólo cubren el
cuadro a una distancia, así que se ensanchan con la cámara en vez de mostrar
su propio borde.

---

## Arquitectura

```
src/
  core/      Game (orquestador + loop), settings, palette, Input, rng
  sim/       World (toda la simulación), types, paths, formations
  render/    FieldRenderer, EntityView, CameraRig, PostFX
    materials/   ToonMaterial (cel), OutlineMaterial (casco invertido)
    geometry/    Build (toolkit), Hulls (todos los cascos procedurales)
  fx/        ParticleSystem, Emitters, ExplosionSprites, Debris, Shockwave, Trail
  audio/     Synth, sfxRecipes, TrackPlayer (OST grabado)
  ui/        Hud, hud.css, hudTypes
  world/     Backdrop (estrellas + nebulosa)
```

Dos reglas sostienen todo:

1. **La simulación no sabe que existe Three.js.** `World` es un estado plano que
   emite eventos (`SimEvent`) a una cola. Audio, FX, HUD y cámara los consumen;
   ninguno de ellos puede escribir de vuelta en la simulación.
2. **El HUD es DOM, no WebGL.** Se posiciona sobre el rect real del canvas, así
   que escala limpio con cualquier resolución y no cuesta draw calls.

---

## Paleta

Los colores vienen de la paleta ASCII de 64 del juego original
(`src/utils/palette.py`), que es el ADN visual del proyecto. Hay 6 temas
(`blue_void`, `pink_void`, `mars`, `teal`, `purple_dusk`, `gold_amber`); `C`
rota entre ellos en runtime y todo —materiales, rim, bloom, grade, HUD— se
re-tiñe.

---

## Verificación

```bash
npx tsc --noEmit          # typecheck estricto, 0 errores
npx vite build            # build de producción
node tools/playtest.mjs "http://localhost:4173/?capture=1" artifacts/playtest-out
node tools/aim-check.mjs "http://localhost:4173/?capture=1" artifacts/aimcheck-out
node tools/aim-check.mjs "file:///F:/AI/MM/void-hunter-3d/void-hunter-3d.html?capture=1" artifacts/aimcheck-single
```

> El `?capture=1` va en **todas** las corridas, también contra `file://`. Además
> de `preserveDrawingBuffer`, abre la sonda de debug (`window.voidHunter`) que
> los dos harnesses leen. El HTML que abre el jugador por doble clic no lleva
> esa sonda —no tiene por qué— así que una corrida sin el flag no falla de
> forma legible: los checks caen por `null`.

El playtest levanta Chromium (Playwright), juega en serio, toma capturas en
cada momento clave y reporta errores de consola, FPS y luma media del playfield.
`?capture=1` habilita `preserveDrawingBuffer` para que las capturas no salgan
negras.

Los dos harnesses usan `tools/browser.mjs` para lanzar Chromium. Playwright
pina una revisión exacta de navegador y la caché local no siempre la tiene — un
`npm install` que sube la versión de playwright deja la caché con otra y todo
launch falla con *"Executable doesn't exist"*. El helper intenta la revisión
pinned y, si no está, usa cualquier Chromium ya cacheado.

El `aim-check` es el que responde "¿la nave está apuntando a donde creo?".
Son **20 checks** en total:

| Check | Qué prueba |
|---|---|
| `camera at CAMERA_DISTANCE = 60` | `camZ` = `CAMERA_DISTANCE` y el playfield entero entra en cuadro |
| `enemies face DOWN` | nose-Y medio de los enemigos vivos < 0 (`-1` = derecho abajo) |
| `nose tracks the pointer` | el ángulo del morro contra el ángulo al cursor, recalculado desde el cursor, no leído del aim |
| `shot heading never changes` | el rumbo de una bala no se mueve aunque el aim gire 90° después del disparo |
| `shot heading matches aim at rest` | con el cursor quieto, el rumbo del disparo es `atan2(aimY, aimX)` |
| `crosshair tracks the mouse` | el reticle 3D está a menos de 3 px del puntero y su textura tiene pixeles pintados (no es un canvas en blanco) |
| `audio mix and the OST track` | bus de SFX en 0.85, laser con un total de 0.65 (−35%), el `AudioContext` realmente en `running` (no sólo existente), y la pista grabada sonando: loop de 24 s en el título, pista completa en juego |
| `the pause screen has three volume controls` | los seis botones de la pausa mueven el valor en el DOM, en el probe y en el `localStorage`, y la partida vuelve a `PLAYING` |
| `the audio buses run at the levels the player set` | con el juego corriendo, la ganancia aplicada de cada bus (música, efectos, master) es el nivel **no default** que el jugador dejó: 0.95 / 0.9 / 0.85. Comparar contra los defaults (0.9 / 0.85 / 0.8) dejaría pasar a un bus sin cablear |
| `the volume mix survives a reload` | los tres niveles guardados (música, efectos, master) vuelven después de recargar la página |
| `ship settles on the cursor` | la nave converge al cursor dentro del deadzone |
| `laser beam is drawn along the aim` | la rotación del mesh del haz contra `aimDeg` |
| `no page errors` | la corrida entera no lanzó excepciones ni errores de consola |
| `no page errors after the reload` | la recarga —la que reparsea el mix persistido— tampoco lanzó excepciones |
| `a corrupt persisted mix falls back to the defaults` | un `localStorage` roto (JSON inválido) deja los volúmenes en 90 / 85 / 80 en vez de romper el arranque |
| `losing focus or leaving the window ends pointer control` | el `blur` y el `pointerleave` apagan el control del puntero y el cursor del sistema vuelve |
| `the pointer clamps to the canvas edge` | un puntero fuera del canvas se clampea a su borde: la mira no se sale del cuadro |
| `the aim snaps instead of easing` | el primer valor que toma el aim es ya el final: no interpola |

Los checks de volumen **no** comparan contra los valores por default: el
harness deja la música en 95%, los efectos en 90% y el master en 85% a
propósito, así que un bus que nunca recibe el valor del slider (o sea, sin
cablear) no puede dar verde.

Los últimos dos son guards de regresión de bugs que las capturas no pueden
ver: la proyección del puntero (un aliasing que mandaba el "cursor" a 400
unidades y clavaba la nave en el borde) y el haz del láser (una quad de 0.55
unidades, invisible en un PNG). El check calcula el ángulo esperado **desde
el cursor y la posición de la nave**, no desde el campo `aimDeg` del juego: si
no, la aserción sólo se compararía consigo misma.

> Bajo render por software (SwiftShader) el playtest da 30-45 FPS y el
> `autoQuality` apaga el post-FX tras 360 frames por debajo de 40. Eso no
> representa hardware real — en una GPU de verdad va a 120.

---

## Notas de implementación

**Por qué el lineado usa casco invertido y no post-proceso.** Un outline por
casco invertido con normales *soldadas* (`computeOutlineNormals`) es lo que
evita las grietas en las aristas duras. Si usás las normales de la geometría
plana, cada arista de 90° abre una costura negra en el contorno. El offset se
aplica en clip space, así que el grosor es constante en píxeles sin importar la
distancia a la cámara.

**Por qué las partículas no tocan la CPU.** La integración es una fórmula cerrada
(drag lineal + gravedad), evaluable punto por punto en el vertex shader. El
buffer solo se escribe al emitir; el frame solo avanza un uniform de tiempo.

**Por qué los bosses se auto-ajustan.** Los 4 cascos de boss están autorados a
tamaños "unit" muy distintos, así que un `scale` compartido hacía que NEMESIS
llenara el viewport y GOLIATH se perdiera. `FieldRenderer` mide el bounding box
del hull y lo escala contra el **radio de colisión**, que es el número que el
gameplay ya usa — así la silueta y la hurtbox nunca se separan.

**Por qué el OST es el único asset del proyecto.** Todo lo demás se genera en
runtime: geometría, shaders, SFX, y hasta la música de título / victoria /
game-over. El OST es una grabación real, así que necesita un archivo — y un
archivo de 99 MB (WAV 24-bit estéreo a 48 kHz) no entra en un HTML portable.

El formato se decidió midiendo el master, no por intuición:

| | Archivo | HTML | Pérdida |
|---|---|---|---|
| WAV 24-bit (origen) | 99.4 MB | 133 MB | ninguna |
| FLAC (lossless) | 68.9 MB | 92.6 MB | ninguna |
| MP3 320k | 13.8 MB | 19.1 MB | casi transparente |
| **Opus 128k** | **6.3 MB** | **9.3 MB** | mejor que MP3 128k |
| MP3 128k | 5.5 MB | 8.3 MB | corta a ~16 kHz |

Dos mediciones mandaron la decisión. La primera: el master **no** es un MP3
escalado — hay contenido real arriba de 18 kHz (peak −21 dB) e incluso de 21 kHz
(peak −33 dB), así que el MP3 de 128k estaba tirando información de verdad. La
segunda: **FLAC sólo lo comprime un 31%** (99.4 → 68.9 MB), cuando la música
normal baja a 50-60%. Eso dice que el master ya tiene mucho ruido, o sea que
lo único que aporta el WAV es **ancho de banda** — y Opus a 128k lo conserva
hasta ~20 kHz, beating MP3 al mismo bitrate.

**Caveat de navegador:** `decodeAudioData` con Opus funciona en Chrome y Firefox
desde hace años, pero en Safari recién desde 15.4 (2022). Si el decode falla,
`Synth` le devuelve la música al sintetizador — el gameplay nunca queda mudo.

Dos detalles más que no son obvios:

- **El decode arranca en la pantalla de título**, no cuando empieza la partida.
  `decodeAudioData` expande 6:02 de Opus a un AudioBuffer float32 de ~139 MB de
  RAM y tarda unos cientos de milisegundos. Si el decode empezara al press de
  Enter, la música entraría con delay. `Synth.unlock()` lo dispara apenas se
  crea el `AudioContext`, así que para cuando el jugador aprieta Start ya está
  listo.
- **La pista entra por el mismo `bgmBus` que los patrones sintetizados**, así
  que el lowpass de pause, el volumen master y el mute le aplican igual. Y en
  pause la pista **no se detiene**: se fades el bus a cero y el source sigue
  corriendo, porque un source detenido y reiniciado rebobina la música cada
  vez que despausás.

**Por qué los menús suenan un loop de 24 s y no una pista entera.** La pista completa
son 6:02. En el título no la vas a escuchar entera, y hacer entrar 6 minutos de música
en un menú es hacer que el jugador espere. El loop toma los **primeros 24 s** de la
misma grabación y los repite: la costura de 24 s no es continua en fase, así que los
extremos llevan un fade de 30 ms (`SEAM_FADE_S`) — sin ese fade el empalme se oye como
un clic. Los dos buffers salen del **mismo decode**: el de 24 s es una copia recortada
del grande, no un segundo `decodeAudioData`. Los patrones sintetizados quedan como
fallback para los navegadores que no pueden decodificar Opus (Safari < 15.4).

**Por qué el bus de SFX baja y el laser baja todavía más.** `DEFAULT_SFX_VOLUME` (0.85) baja
un 15% **todo** el bus de efectos, así la OST grabada no compite con las explosiones.
El laser (click derecho) lleva además `LASER_GAIN_SCALE`, o sea un 23,5% más
sólo sobre su voz: el total es `0.85 × 0.7647 = 0.65`, un 35% más bajo que antes. El
scale va en la **ganancia de la voz**, no en el bus, porque el bus ya lo aplica: si
fuera al revés, el laser bajaría dos veces.

**Por qué la mira es un sprite y no un objeto del mundo.** La mira es un `THREE.Sprite`
con una textura dibujada a runtime en un canvas (el proyecto no tiene assets de
imagen): siempre mira a la cámara sin una línea de rotación, y `depthTest: false` la
deja encima de las naves. Va 0.4 unidades delante del plano de juego, y por eso el
check del harness la compara con 3 px de tolerancia y no 1. El cursor del sistema se
oculta **sólo mientras se vuela** —ahí la mira 3D es el indicador, y `pointerleave` lo
apaga cuando el puntero sale de la ventana—, pero **vuelve en la pausa y en los menús**:
allí hay botones que hay que poder apuntar.

**Por qué las explosiones son un spritesheet de 12 frames.** Una explosión departículas sólo puede ser una *nube*: N puntos independientes, cada uno en su
propia balística. Una explosión dibujada se lee porque tiene **silueta** que
cambia frame a frame — el núcleo se contrae mientras la bola de fuego se
expande, el borde se rasga. Eso es lo único que la integración por partícula no
puede falsificar con pocas partículas.

`ExplosionSprites` es un atlas de 12 celdas (4×3 de 256 px) + un quad por
explosión, con el índice de frame como función de la edad. Dos decisiones que no
son obvias:

- **El atlas se genera en runtime a un canvas**, no es un PNG. Un atlas embebido
  sumaría 100–300 KB al HTML por un efecto de 200 ms. El swap por un atlas
  dibujado a mano es cambiar una función (`buildAtlas`), manteniendo
  `FRAMES`/`COLS`/`ROWS` alineados con su layout.
- **La integración es analítica**, como `ParticleSystem`: los atributos por
  instancia se escriben sólo al emitir y un frame avanza **un** float. 96
  instancias, un draw call, cero CPU.

Sólo las capas 3 y 4 de `explode()` (bola de fuego y humo) salen del
spritesheet. El shockwave, el flash de núcleo, las chispas y las brasas siguen
siendo partículas: ya son geométricas, y la superposición de capas es lo que
hace que una muerte se lea como un evento y no como un sprite que desaparece.
Por el mismo motivo el atlas **no** dibuja ni anillo ni filamentos de brasa: se
probaron y ambos salían mal — un anillo de trazos rectos y uniformes parecía
una rosa de los vientos — y el campo ya tiene dos ondas de choque propias.

**Por qué el relieve de detalle no es un normal map.** Un normal map necesita
UVs y tangentes; los cascos procedurales están mergeados de primitivas y no
tienen ninguna de las dos cosas. Así que el relieve se calcula **en object
space** sobre `vLocal` — que el shader ya tenía por las panel lines — y el
gradiente se rota a world space con la misma base que produjo `vNormalW`. Sin
textura, sin tangentes, sin un solo byte en el build.

Tres cosas que sólo aparecieron mirando el resultado, no los números:

- **La frecuencia tiene que ser baja.** El casco del jugador mide ~3 unidades
  de objeto y aparece a ~120 px. Un período de 1/3.2 ponía ~10 celdas de ruido
  en la nave, y eso se lee como grano que centellea al moverse. `bumpScale: 2.2`
  da comba ancha de chapa.
- **La amplitud tiene que ser menor que el ancho de una banda.** La respuesta
  difusa está cuantizada en 3 bandas duras, así que una normal que se mueve más
  rápido que el ancho de banda no se lee como detalle: voltea píxeles entre
  bandas y se lee como moteado. 0.13 inclina la normal ~7°, que mueve el borde
  de banda orgánicamente sin romperlo.
- **La octava gruesa tiene que pesar más** (0.78 vs 0.22) por la misma razón.

Va detrás de `#ifdef USE_BUMP`, así que los ~24 materiales que no lo piden no
pagan ni las varyings extra ni los taps de ruido — a cambio de una segunda
variante compilada del programa, que es una sola vez. Y va sólo en el jugador y
los bosses: en un enemigo de 30 px es invisible, y en un fragment shader que ya
calcula bandas, rim, spec y grain cada tap cuenta.

Es ajustable en runtime con `debug.setBump(0..0.5)`, que es la única forma
razoonable de juzgar un parámetro de look: el relieve que en reposo se lee como
chapa puede leerse como ruido en cuanto la nave se mueve.

**Por qué el synth sigue sonando un instante después de pedir la pista.** Decodificar
6:02 de Opus tarda de 300 ms a 1,5 s. Durante esa ventana el patrón sintetizado sigue
debajo de la pista y la pista entra con un fade de 250 ms cuando el decode aterriza
(`onTrackStarted` corta el scheduler). Un menú en silencio durante medio segundo se
siente como un error; una transición de medio segundo no.

**Por qué los volúmenes viven en la pausa y no en el HUD.** El HUD es chrome de
combate: la pausa es el único momento en que el juego no está mirando el campo, y es
ahí donde un control de volumen tiene sentido. Los tres son multiplicadores de su bus
(música / efectos / master) en pasos de 5%, y arrancan en el mix original —90 / 85 /
80— así que abrir el juego no cambia una sola cosa. El laser no tiene control propio:
es una voz del bus de efectos y su atenuación está congelada contra el default, así
que se mueve con EFECTOS y nunca se atenúa dos veces.
