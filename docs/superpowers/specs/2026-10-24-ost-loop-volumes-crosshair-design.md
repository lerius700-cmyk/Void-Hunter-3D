# OST loop + audio mix + puntería instantánea — diseño

**Date:** 2026-10-24
**Status:** aprobado (secciones 1–4)
**Project:** void-hunter-3d — vertical shmup on Three.js + Vite + TypeScript.

## 1. Goal

Cuatro cambios encadenados, todos sobre el estado actual ya verificado:

1. Los OST que hoy son sintetizados (título / victoria / game-over) pasan a ser
   un **loop de los primeros 24 segundos** de la canción del juego.
2. **SFX −15%**, y el **láser del click derecho −35%** en total (−15% del bus
   más un −20% extra en su propia voz).
3. La **punta de la nave apunta al mouse sin latencia**, el **cursor del SO se
   oculta** mientras el puntero está en la página, y aparece una **mira roja
   espacial** (billboard 3D) en el punto exacto del mouse.
4. Los **disparos nunca cambian su rumbo**: salen en la dirección del mouse en
   el instante del disparo y vuelan recto para siempre.

## 2. Non-goals

- No se cambia la geometría de los cascos, ni la cámara, ni el gameplay.
- No se cambia el `Synth` de SFX: sólo los volúmenes y la fuente de BGM.
- La **misil enemiga** (`b.style === 4`) sigue homeando: es un arma enemiga,
  no un disparo del jugador. El **trail** de las balas tampoco cambia: es
  visual y no toca el rumbo.
- No se agregan dependencias ni assets. La mira se genera proceduralmente.
- La música sintetizada **no se borra**: queda como fallback si el Opus no
  decodifica (Safari < 15.4).

## 3. Audio

### 3.1 Loop de 24 segundos

`TrackPlayer` sigue decodificando **una sola vez** el Opus completo (6:02,
48 kHz estéreo). Sobre ese buffer se construyen dos piezas:

| Buffer | Contenido | Uso |
|---|---|---|
| `full` | los 6:02 completos | `gameplay`, `boss` |
| `loop` | los primeros 24 s, copiados | `title`, `victory`, `gameover` |

**Fades de costura.** Un corte arbitrario de 24 s de un track de rave no es
continuo en fase, así que el loop haría *click*. Los dos buffers reciben un
**fade lineal de 30 ms** en sus extremos, aplicado sobre los datos del
`AudioBuffer` (no sobre un GainNode — un loop de `AudioBufferSourceNode` no
admiteAutomation por ciclo):

- `full`: fade-out en los últimos 30 ms y fade-in en los primeros 30 ms →
  la costura 6:02 → 0:00 cierra en silencio.
- `loop`: fade-out en sus últimos 30 ms. El fade-in lo hereda de `full`, porque
  se copia de él.

A 48 kHz, 30 ms son **1440 muestras** y 24 s son **1 152 000 muestras**.

**Cambio de fuente.** `TrackPlayer.play(ctx, dest, source)` con
`source: 'full' | 'loop'`:

- Si el `source` pedido **difiere** del que está sonando → se detiene el
  source actual y arranca uno nuevo con el buffer correcto.
- Si es el **mismo** → no se toca. Esto importa: `gameplay` → `boss` son dos
  modos con la misma música, y reiniciar ahí cortaría la canción justo en el
  momentodramático.

`Synth.setBgmMode(mode)` elige el source: `'full'` para `gameplay`/`boss`,
`'loop'` para el resto. El sintetizador queda como fallback si el track
rompió.

### 3.2 Volúmenes

El láser **ya pasa por `sfxBus`**, así que bajar el bus lo baja a él también.
El −20% extra va en su propia voz, que es el único choke point de los dos
sonidos del láser.

| | Antes | Después | Efectivo |
|---|---|---|---|
| `SFX_BUS_GAIN` (`Synth.ts:47`) | `1` | **`0.85`** | −15% en todo lo del bus: explosiones, shots, hits, UI |
| `LASER_GAIN_SCALE` (nuevo) | — | **`0.8`** | aplicado a `gain` en `startLaser` (`0.22 * gain`) y en `laserTick` (`0.1 * gain`) |
| **Láser total** | `1` | — | `0.85 × 0.80` = **`0.68`** → **−35% exacto** |

## 4. Aim y disparos

### 4.1 Aim instantáneo

`World.ts:706` — el lerp del aim desaparece:

```diff
- p.aimDeg += angleDelta(p.aimDeg, targetAimDeg) * Math.min(1, PLAYER_AIM_LERP_PER_S * dt);
+ p.aimDeg = targetAimDeg;
```

- `PLAYER_AIM_LERP_PER_S` queda sin uso → se elimina de `settings.ts`.
- El import de `angleDelta` en `World.ts` queda sin uso → se elimina
  (`noUnusedLocals` está en `true`, rompería el typecheck).
- **Se mantiene el deadzone de 0.875 u** (`PLAYER_AIM_DEADZONE`): dentro de él
  el aim congela en su último valor, así la nave no gira enloquecidamente
  cuando el cursor cae sobre el casco. Es un requisito explícito del usuario.
- `wrapDeg` sigue en su lugar: el aim puede cruzar los 180° cuando el cursor
  pasa de un lado al otro de la nave.

### 4.2 Disparos con rumbo fijo

En `World.updateBullets` se elimina el bloque `if (b.friendly)` que
reescribía `b.vx`/`b.vy` en cada tick (el homing).

La velocidad queda fijada en el spawn: `v = aim × PLAYER_BULLET_SPEED`. Nunca
se vuelve a tocar. Como el aim ahora es instantáneo, la dirección de la bala
es exactamente la del mouse en el instante del disparo — **cero latencia** — y
después vuela recta.

Los shots del jugador usan `b.style` 0 y 2; ni el giro de espiral (`style === 3`)
ni la misil homing (`style === 4`) los tocan.

## 5. Mira roja y cursor

### 5.1 Ocultar el cursor del sistema

- `document.body.style.cursor = 'none'` mientras el puntero esté dentro de la
  página; `''` cuando sale.
- `Input.pointer.active` es la fuente de verdad (ya existe, se pone en `true`
  en `pointermove`). Hoy **nunca se limpia**: se le agrega un listener de
  `pointerleave` sobre `document` que lo vuelve a `false`. Eso además hace que
  la nave deje de perseguir el mouse cuando el puntero sale de la ventana, que
  es lo correcto.
- Override en `hud.css`: `.vh-hud__toggle { cursor: pointer }` para que los
  botones de pause / post-FX del HUD no hereden el cursor invisible.

### 5.2 La mira roja (billboard 3D)

Archivo nuevo `src/render/Crosshair.ts`.

- Un `THREE.Sprite` — el billboard canónico de Three.js, siempre mira a la
  cámara sin código de rotación.
- Textura **generada proceduralmente** a un canvas de 128×128: retícula de 4
  brazos con hueco central y un punto al medio, en rojo. Sin PNG, sin asset.
- `SpriteMaterial` con `transparent: true`, `depthTest: false`,
  `depthWrite: false` y `renderOrder` alto → **siempre visible**, nunca tapada
  por una nave. Una retícula tiene que verse siempre.
- Posición: la **posición world del mouse sobre el plano z=0**, la misma que ya
  computa `Input.pointerToWorld` para el aim → la mira y el morro quedan
  exactamente alineados.
- Tamaño fijo en unidades de mundo (~1.2 u), así escala con la perspectiva.
- Visible **sólo** con `pointer.active`, y **en todas las fases** — también en el
  título. Es un indicador del puntero, no un elemento de juego: la nave no
  apunta a ningún lado en el menú, pero la mira sigue al mouse. Por eso su
  posición se calcula con la proyección del puntero directamente, **no** con el
  `aimPoint` gated por fase que usa el gameplay.

`FieldRenderer` la posee y expone `setCrosshair(x, y, visible)`; `Game` la
alimenta cada frame con la posición del mouse ya calculada para el aim.

## 6. Verificación

### 6.1 Checks nuevos y modificados en `tools/aim-check.mjs`

El check existente `shots leave along the nose` **cambia de significado**: con
disparos de rumbo fijo, comparar el rumbo de una bala *ya disparada* contra el
aim *actual* es incorrecto por diseño (la bala no sigue al mouse). Se
reemplaza por dos checks que sí miden lo pedido:

| Check | Qué prueba |
|---|---|
| `shot heading never changes` | Disparo, muestro el rumbo de la bala, espero 0.3 s, vuelvo a muestrear → debe ser **idéntico** (< 0.5°). Es el guard exacto de "nunca cambia su rumbo". |
| `shot heading matches aim at rest` | Con el cursor **parado**, el rumbo de la bala debe coincidir con el aim dentro de 1° (con aim instantáneo y cursor quieto, es exacto). |
| `crosshair tracks the mouse` | La posición en pantalla de la retícula coincide con la del mouse dentro de 2 px, y la retícula está visible con el puntero activo. |
| `audio mix gains` | `sfxBus.gain === 0.85` y el escalado del laser `0.8`, con el efectivo `0.68`. Se lee de un probe nuevo en `Game.debug.audio()`. |

El resto queda igual: cámara, enemigos mirando abajo, el morro siguiendo al
puntero, la nave convergiendo al cursor, el haz del láser alineado con el aim,
el playfield iluminado y sin errores de página.

**Total: de 9 checks a 12.**

### 6.2 Verificación de cada fase

Después de cada task:

```bash
cd F:\AI\MM\void-hunter-3d
npx tsc --noEmit          # 0 errores
npx vite build            # 0 errores
node tools/aim-check.mjs "http://localhost:4173/?capture=1" aimcheck-<task>
```

Después de la última task:

```bash
npm run playtest          # 0 errores, 0 warnings
npm run single            # regenera void-hunter-3d.html
npm run verify            # 0 referencias externas
node tools/aim-check.mjs "file:///F:/AI/MM/void-hunter-3d/void-hunter-3d.html" aimcheck-single
```

Y una captura visual de la mira nueva sobre el ship, a 4×, para confirmar que
la retícula roja queda alineada con el morro.

## 7. Mapa de archivos

| Archivo | Cambio |
|---|---|
| `src/audio/TrackPlayer.ts` | Buffer `loop` de 24 s, fades de 30 ms, `play(ctx, dest, source)` |
| `src/audio/Synth.ts` | `SFX_BUS_GAIN` 0.85, `LASER_GAIN_SCALE` 0.8, selección de source en `setBgmMode` |
| `src/core/settings.ts` | Eliminar `PLAYER_AIM_LERP_PER_S` |
| `src/sim/World.ts` | Aim instantáneo; eliminar el bloque de homing; import de `angleDelta` fuera |
| `src/render/Crosshair.ts` | **Nuevo** — sprite con retícula procedural |
| `src/render/FieldRenderer.ts` | Poseer la mira, exponer `setCrosshair` |
| `src/core/Game.ts` | Alimentar la mira cada frame, manejar el cursor del body, probes de debug |
| `src/core/Input.ts` | `pointerleave` → `pointer.active = false` |
| `src/ui/hud.css` | `.vh-hud__toggle { cursor: pointer }` |
| `tools/aim-check.mjs` | Los 4 checks de §6.1 |

## 8. Riesgos y limitaciones conocidas

- **El aim instantáneo es más brusco.** Con el lerp el morro "acompañaba" el
  movimiento del mouse. Ahora pega. Es lo pedido, pero es un cambio de *feel*
  real, no un refactor. El deadzone de 0.875 u es lo que evita que se vea
  patético cuando el cursor está encima de la nave.
- **El loop de 24 s puede cansar.** Es un loop corto de un tema de 6 minutos.
  Si en la práctica aburre, la alternativa es 60–90 s (mismo mecanismo, otro
  número) o dejar el sintetizador para el título.
- **Safari < 15.4 no decodifica Opus** → cae al sintetizador, que sigue
  funcionando. No hay silencio, pero no hay canción.
- **El cursor invisible puede sorprender** en la primera partida: si el mouse
  sale de la ventana, el cursor del SO vuelve a aparecer.
- **`pointer.active = false` al salir** cambia el comportamiento de la nave:
  deja de perseguir el mouse. Es lo correcto, pero es un cambio de input que
  no estaba pedido explícitamente y que queda anotado acá.

## 9. Open questions

Ninguna. La sección 8 lista los riesgos conocidos; ninguno requiere decisión
antes de implementar.
