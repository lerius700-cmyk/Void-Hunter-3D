# Spec — Pantalla de pausa con control de volumen (3 valores)

**Fecha:** 2026-10-25
**Proyecto:** `void-hunter-3d` — Three.js + TypeScript + Vite, en `F:\AI\MM\void-hunter-3d`
**Estado:** aprobado por el usuario (diseño + control −/+ con porcentaje)

---

## 1. Qué se pide

La pantalla de pausa del juego (hoy: `SYSTEM HOLD` / `PAUSED` / `SIMULATION SUSPENDED`)
gana un bloque con **tres controles de volumen independientes**:

| Control | Qué controla | Default | Rango | Paso |
|---|---|---|---|---|
| **MÚSICA** | el bus de música (`bgmBus`) | **90%** | 0–100% | 5% |
| **EFECTOS** | el bus de efectos (`sfxBus`) | **85%** | 0–100% | 5% |
| **MASTER** | la ganancia master (todo) | **80%** | 0–100% | 5% |

Cada control es un par de botones **−** / **+** con el porcentaje al lado.

Los defaults son **el mix actual del juego**, así que abrir el juego no cambia una sola
cosa hasta que el usuario toque algo.

---

## 2. Por qué esos defaults

`BGM_BUS_GAIN = 0.9`, `SFX_BUS_GAIN = 0.85` y `DEFAULT_VOLUME = 0.8` son constantes
hoy (`src/audio/Synth.ts`). Pasan a ser **los valores por defecto** de los tres
controles. El −15% del bus de efectos y el −35% del laser que pidió el usuario en el
plan anterior siguen intactos en el default.

**El laser no tiene control propio:** es una voz del bus de efectos y su `LASER_GAIN_SCALE`
es una constante **congelada** (`0.65 / 0.85`). Si se calculara contra el volumen vivo de
efectos, mover el control de EFECTOS le cambiaría la voz dos veces (una por la voz, otra
por el bus). Congelada, el laser se mueve con EFECTOS y conserva su relación con las
demás voces.

**Relación con el mute:** el mute (`Ctrl+M` / el botón SOUND) sigue mandando sobre el
master: `master.gain = muted ? 0 : masterVolume`. Con el mute activo los tres controles
siguen siendo editables y se ven, pero no se oye nada.

**En pausa no hay música:** el fade de pausa baja `bgmBus.gain` a 0, así que un cambio en
MÚSICA se oye recién al reanudar. Es el comportamiento correcto de una pausa.

---

## 3. Componentes

### 3.1 `src/audio/Synth.ts` — la plumbing del audio

**Constantes nuevas** (reemplazan a `BGM_BUS_GAIN` y `SFX_BUS_GAIN`):

```ts
/** Default bus levels — the mix as designed. The user sliders start here. */
const DEFAULT_MUSIC_VOLUME = 0.9;
const DEFAULT_SFX_VOLUME = 0.85;
const DEFAULT_MASTER_VOLUME = 0.8;
```

`LASER_GAIN_SCALE` pasa a `0.65 / DEFAULT_SFX_VOLUME` — **la constante congelada**, no
el valor vivo.

**Estado:**

```ts
private musicVolume = DEFAULT_MUSIC_VOLUME;
private sfxVolume = DEFAULT_SFX_VOLUME;
private volume = DEFAULT_MASTER_VOLUME;   // el master ya existía
```

**API pública nueva:**

```ts
get musicVolume(): number
get sfxVolume(): number
get masterVolume(): number   // ya existía

setMusicVolume(v: number): void
setSfxVolume(v: number): void
setVolume(v: number): void   // ya existía, es el master
```

Los tres setters clampean a `[0, 1]` y rampan el bus correspondiente en 50 ms (para que
no haya clic). `setMusicVolume` **no** toca el bus si la música no está audible
(`bgmAudible === false`): en pausa el bus está en 0 y el siguiente ramp ya usa el valor
nuevo.

**Los 4 ramp targets de `bgmBus`** (`Synth.ts:760, 772, 848, 862`) pasan de
`BGM_BUS_GAIN` a `this.musicVolume`.

**`buildGraph`** crea el bus de efectos con `sfxBus.gain.value = this.sfxVolume` (el
valor restaurado), no con la constante.

**El getter `sfxBusGain`** (lo usa el harness) pasa a
`this.sfxBus?.gain.value ?? this.sfxVolume`.

**El probe `debug.audio()`** expone los tres volúmenes para que el harness pueda
verificarlos: `musicVolume`, `sfxVolume` y `masterVolume` (este último ya existe como
`masterVolume`).

### 3.2 `src/ui/Hud.ts` — la pantalla

La pantalla de pausa (`mkPause`) gana un bloque de tres filas entre el lede y los hints:

```html
<div class="vh-hud__vols">
  <div class="vh-hud__vol" data-vol="music">
    <span class="vh-hud__vol-label">MÚSICA</span>
    <button class="vh-hud__vol-btn" data-dir="-1">−</button>
    <b class="vh-hud__vol-val">90%</b>
    <button class="vh-hud__vol-btn" data-dir="1">+</button>
  </div>
  <!-- idem para sfx y master -->
</div>
```

- Los botones son `<button>` nativos, así que el foco y la activación por teclado
  funcionan solos cuando se llega con el mouse. Ojo: el `Input` previene `' '` y `'Tab'`
  en la ventana, así que el foco por teclado no llega a los botones, y Enter estando en
  pausa además reanuda la partida.
- La pantalla se muestra con `display: none` cuando no está activa → los botones
  ocultos no roban el foco.
- El HUD **no** guarda el estado: solo pinta y avisa. Los clicks salen por
  `HudActions`.

**API nueva del HUD:**

```ts
setVolumes(v: { music: number; sfx: number; master: number }): void
```

Actualiza los tres porcentajes. Se llama al pausar y después de cada ajuste.

**`HudActions` gana una acción:**

```ts
adjustVolume: (which: 'music' | 'sfx' | 'master', delta: number) => void
```

### 3.3 `src/core/Game.ts` — el cableado

- `HudActions.adjustVolume` → aplica el delta (5% = 0.05) al control indicado,
  refresca el HUD y guarda en `localStorage`.
- Al pausar (`pause()`), el Game llama `this.hud.setVolumes(...)` con los valores
  actuales, así la pantalla muestra siempre la verdad.
- Al arrancar, el Game **restaura** los volúmenes desde `localStorage` y los aplica al
  `Synth` antes de que exista el `AudioContext` (el grafo se arma con esos valores).

### 3.4 Persistencia

Clave `vh3d.volumes` en `localStorage`, con un JSON:

```json
{ "music": 0.9, "sfx": 0.85, "master": 0.8 }
```

Se guarda en cada cambio y se lee una vez al arrancar, con `try/catch` como el
`saveBest` que ya existe. Un JSON corrupto o ausente → los defaults, sin romper nada.

---

## 4. Data flow

```
click en [+] de MÚSICA
  → HudActions.adjustVolume('music', +0.05)
  → synth.setMusicVolume(0.95)      ← clampea, guarda, ramp de 50 ms
  → hud.setVolumes({music: .95, …}) ← repinta los tres porcentajes
  → localStorage['vh3d.volumes']    ← se persiste
```

Al reanudar: `startBgm()` → `bgmBus.gain` se rampa a `this.musicVolume` ✓.

---

## 5. Errores y casos borde

| Caso | Qué pasa |
|---|---|
| `localStorage` ausente o bloqueado | `try/catch` → los defaults, el juego sigue |
| JSON corrupto en `localStorage` | `try/catch` + validación de rango → defaults por control |
| Un valor fuera de `[0,1]` en el JSON | se clampea al leerlo (los setters del `Synth` clampean igual) |
| El usuario aprieta **−** con el valor en 0% | no hace nada: el setter clampea a 0 y el porcentaje no baja de 0% |
| El usuario aprieta **+** con el valor en 100% | no hace nada: el setter clampea a 1 y el porcentaje no pasa de 100% |
| El usuario pone MÚSICA en 0 | el ramp del bus apunta a 0 → silencio, sin crash |
| El usuario pone MASTER en 0 | `master.gain = 0` → silencio (distinto del mute) |
| El audio no está desbloqueado todavía | los getters devuelven el valor guardado; los setters no tienen bus → no-op seguro |
| El usuario ajusta el volumen en pausa | el bus de música está en 0 → el cambio se oye al reanudar |
| `Ctrl+M` con el master en 80% | el mute manda: `master.gain = 0`; al desmutear vuelve a 80% |

---

## 6. Verificación

### 6.1 Checks nuevos en `tools/aim-check.mjs` — `the pause screen has three volume controls`

Son **tres** checks nuevos, no uno: el de los volúmenes, el de las ganancias
aplicadas y el del reload.

1. Pausar la partida (tecla `p`) → assert: la fase es `PAUSED`.
2. Leer del DOM los tres porcentajes (`[data-vol="music"] .vh-hud__vol-val` etc.)
   y del probe `debug.audio()` los tres volúmenes. Como el harness abre un contexto
   nuevo de Playwright, el `localStorage` arranca vacío → los defaults son
   90 / 85 / 80.
3. Click en `[+]` y en `[−]` de **las tres filas**: los **seis** botones. El valor
   **intermedio**, el que queda después del `[+]`, se asserta también: una ida y
   vuelta que no moviera nada dejaría el mismo valor y el check seguiría verde.
   Con los defaults, el intermedio es **95% / 90% / 85%**.
4. Después de la vuelta: assert que el DOM volvió a 90 / 85 / 80, que el probe
   quedó en 0.9 / 0.85 / 0.8 **y** que `localStorage['vh3d.volumes']` quedó en
   0.9 / 0.85 / 0.8 — los tres sitios coinciden.
5. Click en el `[+]` de MÚSICA → assert: el DOM pasa a 95%. El `localStorage` se
   leyó **antes** de ese click (en 0.9 / 0.85 / 0.8); el 0.95 persistido lo
   asserta el check del reload (punto 8), que es donde el 0.95 llega a existir.
6. Reanudar (tecla `p`) → assert: la fase vuelve a `PLAYING` (una reanudación rota
   dejaría el playfield congelado detrás del overlay sin que se note) y que el
   probe quedó con la música en 0.95 y las ganancias de efectos y master en
   0.85 / 0.8.
7. Check `the audio buses run at the levels the player set`: con el juego
   corriendo, la **ganancia aplicada** de cada bus (`bgmBusGain`, `sfxBusGain`,
   `masterGain`) es el nivel que el jugador dejó — con el mix por defecto,
   0.9 / 0.85 / 0.8.
8. Check `the volume mix survives a reload`: marcar la página, recargar, y assert
   que **el marcador desapareció** (si el `reload()` no ocurriera, el check leería
   el valor en memoria y probaría nada) **y** que el nivel guardado (95%, que no
   es el default) volvió.

Los checks entran en el bloque de checks existente: **12 → 15**.

> El valor guardado es `0.9500000000000001` y no `0.95`: IEEE-754 no cae exacto al
> sumar `0.9 + 0.05`. Los checks comparan con epsilon (`< 1e-6`), como el resto del
> proyecto, y la deriva está acotada por el clamp a [0,1].

### 6.2 Verificación general (igual que en las tasks anteriores)

- `npx tsc --noEmit` → 0 errores.
- `npx vite build` → 0 errores.
- `node tools/aim-check.mjs "http://localhost:<PUERTO>/?capture=1" …` → **15/15**.
- `node tools/playtest.mjs …` → 0 errores, 0 warnings.
- `npm run single` + `npm run verify` → el HTML autocontenido.
- `node tools/aim-check.mjs "file:///F:/AI/MM/void-hunter-3d/void-hunter-3d.html" …` → **15/15**.
- Una captura del playtest con la pantalla de pausa: el bloque de volúmenes tiene que
  verse, con los tres valores.

---

## 7. Fuera de scope

- Ecualizador o control por voz (explosiones / laser por separado).
- Un control del laser propio.
- Ajustar el volumen fuera de la pausa (el mute sigue siendo `Ctrl+M` / el botón SOUND).
- Tocar el mix de la Task anterior (los defaults preservan el −15% / −35% tal cual).
- Cambiar el aspecto de la pantalla de pausa más allá del bloque nuevo.

---

## 8. Archivos tocados

| Archivo | Qué cambia |
|---|---|
| `src/audio/Synth.ts` | constantes, estado, getters/setters, ramp targets, `buildGraph` |
| `src/ui/Hud.ts` | el bloque de 3 filas, `setVolumes()`, `HudActions.adjustVolume` |
| `src/ui/hud.css` | los estilos de `.vh-hud__vols` / `.vh-hud__vol*` |
| `src/core/Game.ts` | el cableado de los clicks, la carga/guardado en localStorage |
| `tools/aim-check.mjs` | los checks nuevos (12 → 15) |
| `README.md` | la sección de Controles + una nota de implementación |
