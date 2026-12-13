# Task 1 — Loop de 24 s con fades + selección por modo

**Status:** DONE

## Changes made

### `src/audio/TrackPlayer.ts` — reescritura completa (LF)

- `src/audio/TrackPlayer.ts:1-58` — cabecera reescrita: docstring ahora describe los **dos** buffers (`'full'` 6:02 y `'loop'` 24 s), el Opus inlineado como `data:` URI (antes decía MP3) y el fade de costura de 30 ms.
- `src/audio/TrackPlayer.ts:60-68` — nuevas constantes `LOOP_SECONDS = 24` y `SEAM_FADE_S = 0.03` (`TRACK_GAIN = 0.6` sin cambios).
- `src/audio/TrackPlayer.ts:70-71` — nuevo tipo exportado `export type TrackSource = 'full' | 'loop';`.
- `src/audio/TrackPlayer.ts:73-89` — helpers nuevos `fadeHead(buf, samples)` y `fadeTail(buf, samples)`: ramp lineal a silencio, con tope `Math.min(samples, floor(buf.length / 2))` para no cruzar el centro del buffer.
- `src/audio/TrackPlayer.ts:91-106` — `dataUriToBytes` sin cambios (se mantiene `atob` en vez de `fetch`).
- `src/audio/TrackPlayer.ts:108-121` — campos nuevos: `loopBuffer`, `sourceKind` (qué recording está sonando), `requestedSource` (qué se pidió por última vez).
- `src/audio/TrackPlayer.ts:129-132` — `ready` ahora exige **AMBOS** buffers: `this.buffer !== null && this.loopBuffer !== null`.
- `src/audio/TrackPlayer.ts:135-137` — `decoding` usa `!this.ready` (antes `buffer === null`) para que el estado "decodificando" siga siendo correcto con dos buffers.
- `src/audio/TrackPlayer.ts:149-152` — getter nuevo `currentSource(): TrackSource | null` → devuelve `this.sourceKind`.
- `src/audio/TrackPlayer.ts:157-179` — `prepare()`: decodifica una sola vez y, sobre el buffer completo, aplica `fadeHead` + `fadeTail` (ambos extremos, porque el recording completo también es un loop) y construye el `loopBuffer` de 24 s.
- `src/audio/TrackPlayer.ts:186-195` — método nuevo `buildLoop(ctx, full, fade)`: copia los primeros `LOOP_SECONDS` a un `AudioBuffer` nuevo con `copyToChannel` y le aplica `fadeTail` (la cabeza ya viene heredada del buffer completo). El fade deja la unión 24 s → 0 s en silencio.
- `src/audio/TrackPlayer.ts:204-211` — `play(ctx, dest, source: TrackSource)`: **nueva firma**. Idempotente para el MISMO source (unpause no rebobina); si el source es DISTINTO, hace `stopSource()` y reinicia con el buffer nuevo.
- `src/audio/TrackPlayer.ts:213-217` — `stop()`: ahora delega en `stopSource()`.
- `src/audio/TrackPlayer.ts:219-243` — `stopSource()` nuevo (extraído de `stop()`): libera source + gain y limpia `sourceKind`.
- `src/audio/TrackPlayer.ts:245-270` — `startIfReady()`: elige buffer según `requestedSource` (`'loop'` → `loopBuffer`, `'full'` → `buffer`), setea `src.loopStart = 0` / `src.loopEnd = buffer.duration`, y registra `sourceKind`.

### `src/audio/Synth.ts`

- `src/audio/Synth.ts:33` — import: `import { TrackPlayer, type TrackSource } from './TrackPlayer';`.
- `src/audio/Synth.ts:292-302` — docblock del campo `track` actualizado (la pista ahora suena en todos los modos, no sólo gameplay/boss) + campo nuevo `private trackSource: TrackSource = 'full';`.
- `src/audio/Synth.ts:404-410` — `bgmPlaying` reescrito: `return this.trackActive ? this.track.playing : this.running;` (con guard de `disposed`).
- `src/audio/Synth.ts:692-722` — `startBgm()` reescrito: **la rama de la pista va PRIMERO**. Si `!this.track.broken`, asegura `switchBgmSource(true)`, llama `this.track.play(ctx, bus, this.trackSource)` (respeta el source elegido) y hace el fade-up del bus, con `return`. El scheduler del synth queda como fallback para un navegador sin Opus.
- `src/audio/Synth.ts:740-762` — `setBgmMode()` reescrito: `this.trackSource = mode === 'gameplay' || mode === 'boss' ? 'full' : 'loop'` se asigna **ANTES** del guard `if (!ctx || !bus || this.disposed) return` (corrección deliberada del ledger, P1). Con eso, la llamada desde el constructor de `Game` (que ocurre antes de que exista el `AudioContext`) ya fija `'loop'` para el título. Después: `wantTrack = !this.track.broken`; si cambió la fuente → `switchBgmSource(wantTrack)`, si sigue igual → `this.track.play(ctx, bus, this.trackSource)`.
- `src/audio/Synth.ts:776` — `switchBgmSource()`: la llamada pasa a `this.track.play(ctx, bus, this.trackSource)`.
- `src/audio/Synth.ts:807-822` — `trackState` ahora incluye `source: TrackSource | null` (de `this.track.currentSource`).

**Corrección deliberada del plan (pre-flight scan, P1) — respetada, no revertida:**
1. En `setBgmMode`, la selección del source ocurre ANTES del guard `if (!ctx || !bus || this.disposed) return`.
2. En `startBgm`, la rama de la pista precede a la del synth y es la que decide.

## Validation run and observed results

- `npx tsc --noEmit` → exit 0, sin output.
- `npx vite build` → exit 0:
  ```
  vite v5.4.21 building for production...
  transforming...
  ✓ 47 modules transformed.
  rendering chunks...
  computing gzip size...
  dist/index.html                   2.08 kB │ gzip:   1.09 kB
  dist/assets/style-CNqDFqcg.css   15.16 kB │ gzip:   3.57 kB
  dist/assets/three-7bhRIAot.js   490.46 kB │ gzip: 126.11 kB
  dist/assets/index-DV2CzvAx.js 8,994.33 kB │ gzip: 6,656.53 kB
  ✓ built in 1.93s
  ```
- Probe de audio (`node tools/tmp-audio-loop.mjs`, Playwright vía `tools/browser.mjs`, flags del harness + `--autoplay-policy=no-user-gesture-required`, preview en `http://localhost:4173/?capture=1`) → exit 0, salida literal:
  ```
  title  {"ctx":"running","mode":"title","track":{"ready":true,"playing":true,"decoding":false,"broken":false,"active":true,"source":"loop"},"muted":false,"volume":0.8}
  game   {"ctx":"running","mode":"gameplay","track":{"ready":true,"playing":true,"decoding":false,"broken":false,"active":true,"source":"full"},"muted":false,"volume":0.8}
  boss   {"ctx":"running","mode":"boss","track":{"ready":true,"playing":true,"decoding":false,"broken":false,"active":true,"source":"full"},"muted":false,"volume":0.8}
  errors []
  ```
  Los TRES momentos cumplen la tabla de aceptación: `title` → `"loop"`, `game` → `"full"`, `boss` → `"full"`; en los tres `ready: true`, `playing: true`, `broken: false`; `errors` es `[]`.
- Fin de línea verificado byte a byte: `src/audio/TrackPlayer.ts` LF=241 CRLF=0; `src/audio/Synth.ts` LF=1059 CRLF=0. Se preservó LF en ambos, como exige brief-00.
- Progreso registrado en `docs/superpowers/progress.log`:
  ```
  task 1 ost 24s loop + fades + source selection complete, 2026-10-24T23:58:30
  ```
- El script temporal `tools/tmp-audio-loop.mjs` NO se borró: se movió a `.superpowers/trash/_trash_tmp-audio-loop.mjs` (borrado bloqueado).

## Assumptions

- El código de `TrackPlayer.ts` y de los métodos tocados de `Synth.ts` se copió **literalmente** del brief (task-1-brief.md Steps 1 y 2a–2g), incluyendo los valores exactos `LOOP_SECONDS = 24`, `SEAM_FADE_S = 0.03`, `TRACK_GAIN = 0.6` y la firma `play(ctx, dest, source)`.
- Los números de línea citados arriba son los de la versión final de cada archivo tras las ediciones.
- El probe corrió contra el build de `npx vite build` servido por `npx vite preview --port 4173` (puerto 4173 verificado libre antes de arrancar).
- `decoding: false` en los tres momentos es lo esperado: el decode arranca en `Synth.unlock()` y termina antes de la primera medición.

## Blockers / remaining risks

- **Sin bugs fuera de scope.** Ningún archivo fuera de `src/audio/TrackPlayer.ts` y `src/audio/Synth.ts` fue modificado.
- **Riesgo funcional menor (no bloqueante, ya cubierto por el brief):** `switchBgmSource(false)` (la rama de fallback del synth) detiene la pista y arranca el scheduler del synth. Con los menús ahora usando la pista, esa rama sólo se alcanza si el decode falla (`track.broken`), caso en el que el comportamiento es el esperado (fallback procedural).
- **Riesgo de audible en la costura del loop:** el fade de 30 ms deja el loop en silencio durante ~60 ms por vuelta (30 ms al final + 30 ms al principio). Es el comportamiento especificado por el brief para hacer la unión inaudible, pero con `TRACK_GAIN = 0.6` y un loop de 24 s la respiración es perceptible; no se ajustó porque los valores son los exactos del brief.
- **Memoria:** el buffer completo (~139 MB float32) más el buffer de loop de 24 s (~9 MB) viven a la vez. El loop se copia desde el buffer completo, así que no hay un segundo decode, pero sí un consumo extra de RAM no medido en este task.
- El servidor `vite preview` levantado en background (puerto 4173) terminó al cerrarse la sesión de shell; no queda ningún proceso de preview vivo.

## Fix round 1/5

Aplicados los 5 cambios del brief `task-1-fix-1.md`. Archivos tocados: `src/audio/TrackPlayer.ts`,
`src/audio/Synth.ts`, `vite.config.ts`, `src/assets.d.ts`. Ningún otro archivo fue modificado.

- **F1** — `src/audio/TrackPlayer.ts:270-285` (`startIfReady()`): el `catch` ahora marca `failed = true`,
  limpia `source`/`sourceKind`, desconecta el `GainNode` (con `try/catch` de `disconnect`) y **llama a
  `this.onFailure()`**. Antes el juego quedaba mudo sin fallback al synth si `createGain` /
  `createBufferSource` / `start` lanzaba.
- **F2** — `src/audio/Synth.ts`: campo nuevo `private bgmAudible = false;` en
  `src/audio/Synth.ts:305-309` (junto a `trackActive`); puesto en `true` en
  `src/audio/Synth.ts:709` (`startBgm()`, justo después del guard de `ctx`/`bus`/`disposed`, antes de
  ambas ramas) y en `src/audio/Synth.ts:817` (`switchBgmSource()`, cuando el bus se rampa hacia
  arriba); puesto en `false` en `src/audio/Synth.ts:742` (`stopBgm()`) y en `src/audio/Synth.ts:438`
  (`dispose()`). Getter `bgmPlaying` reescrito en `src/audio/Synth.ts:412-418`: devuelve `false` si
  `disposed` **o** si `!this.bgmAudible`, y sólo después resuelve
  `this.trackActive ? this.track.playing : this.running`. La pista sigue corriendo bajo la pausa
  (a propósito, para que el unpause no rebobine); lo que cambia es que el getter deja de mentir.
- **F3** — `src/audio/TrackPlayer.ts:71-72` (constante nueva `SOURCE_FADE_S = 0.03` al lado de
  `SEAM_FADE_S`); `src/audio/TrackPlayer.ts:225` (`play()` ahora llama `this.stopSource(true)` al
  cambiar de source) y `src/audio/TrackPlayer.ts:233` (`stop()` público también usa
  `this.stopSource(true)`); `src/audio/TrackPlayer.ts:236-291` (`stopSource(fade = false)`
  reescrito: con `fade` hace ramp del gain a 0 en `SOURCE_FADE_S`, `src.stop(now + SOURCE_FADE_S)` y
  deja el `disconnect` de source y gain para `src.onended`; sin `fade` mantiene el corte duro). El
  source viejo sigue sonando 30 ms mientras entra el nuevo: es un crossfade corto, no un corte.
- **F4** — `src/audio/TrackPlayer.ts:176-179` (`prepare()`): `buildLoop()` se guarda en una local
  `const loop = this.buildLoop(ctx, full, fade);` y si devuelve `null` se hace
  `throw new Error('loop buffer could not be built')`, que cae en el `catch` que ya limpia
  `buffer`/`loopBuffer` y llama `onFailure()`. Antes `ready` quedaba en `false` para siempre y
  `decoding` en `true` eternamente, sin que el synth tomara el relevo.
- **F5** — tres comentarios obsoletos corregidos: `src/audio/Synth.ts:343`
  (`6 minutes of MP3` → `6 minutes of Opus`), `vite.config.ts:20-21`
  (`The OST MP3 rides along` → `The OST Opus rides along`, y `JS chunk at ~7.6 MB.` →
  `JS chunk at ~9 MB.`), `src/assets.d.ts:6` (`the OST MP3 can ride along` →
  `the OST Opus can ride along`). **No** se tocaron los "MP3" correctos: los de
  `tools/encode-ost.mjs`, los del README y la declaración `declare module '*.mp3'` de
  `src/assets.d.ts:9`, que sigue intacta.

### NO HACER respetado

No se aplicó el hallazgo "resume no restaura el bus" sobre `Game.ts:219`. El archivo no fue tocado.

### Validation after the fix

- `npx tsc --noEmit` → exit 0, sin output.
- `npx vite build` → exit 0:
  ```
  vite v5.4.21 building for production...
  transforming...
  ✓ 47 modules transformed.
  rendering chunks...
  computing gzip size...
  dist/index.html                   2.08 kB │ gzip:   1.09 kB
  dist/assets/style-CNqDFqcg.css   15.16 kB │ gzip:   3.57 kB
  dist/assets/three-7bhRIAot.js   490.46 kB │ gzip: 126.11 kB
  dist/assets/index-CKvlrO83.js 8,994.90 kB │ gzip: 6,656.64 kB
  ✓ built in 1.97s
  ```
- Probe de audio (`tools/tmp-audio-loop.mjs`, copiado de
  `.superpowers/trash/_trash_tmp-audio-loop.mjs`; preview en `http://localhost:4173/?capture=1`) →
  exit 0, salida literal:
  ```
  title  {"ctx":"running","mode":"title","track":{"ready":true,"playing":true,"decoding":false,"broken":false,"active":true,"source":"loop"},"muted":false,"volume":0.8}
  game   {"ctx":"running","mode":"gameplay","track":{"ready":true,"playing":true,"decoding":false,"broken":false,"active":true,"source":"full"},"muted":false,"volume":0.8}
  boss   {"ctx":"running","mode":"boss","track":{"ready":true,"playing":true,"decoding":false,"broken":false,"active":true,"source":"full"},"muted":false,"volume":0.8}
  errors []
  ```
  Los TRES momentos siguen cumpliendo la tabla: `title` → `"loop"`, `game` → `"full"`,
  `boss` → `"full"`; en los tres `ready: true`, `playing: true`, `broken: false`; `errors` es `[]`.
- **Comprobación de F2 (pausa):** el getter `bgmPlaying` **no está expuesto** por
  `window.voidHunter.debug.audio()` (ese bloque expone `ctx`, `mode`, `track`, `muted`, `volume` —
  ver `src/core/Game.ts:984-990`). Según el brief, no hace falta agregarlo: la verificación de los
  tres momentos más `errors: []` es suficiente. La corrección de F2 se verificó por lectura de
  código: `bgmAudible` es `false` tras `stopBgm()` y `dispose()`, y `true` tras `startBgm()` y
  `switchBgmSource()`.
- Fin de línea verificado byte a byte: `src/audio/TrackPlayer.ts` LF=295 CRLF=0;
  `src/audio/Synth.ts` LF=1068 CRLF=0; `src/assets.d.ts` LF=22 CRLF=0; `vite.config.ts` LF=44 CRLF=0.
  LF preservado en los cuatro.
- El script temporal `tools/tmp-audio-loop.mjs` se movió de vuelta a
  `.superpowers/trash/_trash_tmp-audio-loop.mjs` (borrado bloqueado).
- El servidor `vite preview` (puerto 4173) fue detenido al terminar; el puerto quedó libre y no
  quedan procesos `node` de vite vivos.

### Concerns del fix round 1/5

- **F3 deja el `GainNode` desconectado de forma diferida:** con `fade`, el `disconnect` del source
  y del gain ocurre en `src.onended`, ~30 ms después del corte. Si el source ya terminó
  (`onended` disparado antes de que se asigne el handler), el `disconnect` no llegaría a correr y el
  gain quedaría conectado al bus en silencio. Es el comportamiento especificado por el brief; el
  nodo queda muteado (gain en 0) y sin fuente, así que no suena, pero es una fuga de nodo menor.
- **F1 y F4 amplían el camino de fallback:** ahora `onFailure()` puede dispararse desde
  `startIfReady()` (no sólo desde el decode) y desde un `buildLoop()` fallido. `Synth.onTrackFailed()`
  llama `switchBgmSource(false)`, que a su vez llama `this.track.stop()` → `stopSource(true)`. Con
  `this.source === null` (porque F1 ya lo anuló), `stopSource()` entra por la rama `if (!src)` y
  desconecta el gain suelto. Es correcto, pero es una ruta nueva que la verificación no ejercita
  (requiere un OOM o un `buildLoop` fallido, que no se puede provocar desde el probe).
- **`bgmPlaying` ahora depende del bus, no del source:** durante un fade de 150 ms del bus hacia
  arriba (`startBgm`), `bgmAudible` ya es `true` antes de que el bus llegue al nivel final. El getter
  puede reportar `true` durante esos ~150 ms en los que el audio todavía está subiendo. Es la
  semántica que pide el brief ("el bus está arriba ⇒ audible"), y la ventana es de 150 ms.

