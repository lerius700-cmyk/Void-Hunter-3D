# Task 1 — Fix round 1/5

Contexto común: `brief-00-common.md`. Requisitos originales: `task-1-brief.md`.
Reporte original: `task-1-report.md`.

La revisión independiente encontró 5 cosas para arreglar y 1 que **no** hay que tocar
(está al final, marcada "NO HACER"). Aplicá los 5 cambios, re-verificá, y **agregá** una
sección de fix al final de `task-1-report.md`.

No cambies nada más. No refactorices. No toques archivos fuera de los listados.

---

## F1 — Importante: `startIfReady()` deja el juego sin música si falla

**Archivo:** `src/audio/TrackPlayer.ts`, método `startIfReady()`.

Hoy el `catch` marca `failed = true` pero **no** llama a `this.onFailure()` y deja el
`GainNode` conectado al bus. Si `createGain` / `createBufferSource` / `start` lanza (OOM
con los 139 MB del buffer), el juego queda mudo y **sin fallback al synth**: es el único
camino que queda para silenciar el juego.

**Reemplazá el `catch` de `startIfReady()` por este:**

```ts
    } catch {
      // A track that cannot start must not leave the game silent: hand the
      // BGM back to the synth patterns.
      this.failed = true;
      this.source = null;
      this.sourceKind = null;
      const gain = this.gain;
      this.gain = null;
      if (gain) {
        try {
          gain.disconnect();
        } catch {
          /* already detached */
        }
      }
      this.onFailure();
    }
```

---

## F2 — Importante: `bgmPlaying` miente durante la pausa

**Archivo:** `src/audio/Synth.ts`.

`stopBgm()` baja el bus a 0 pero **no** detiene la pista: el source sigue corriendo
(mudo) para que el unpause reanude la música donde estaba, en vez de rebobinarla. Eso
está bien, pero `bgmPlaying` ahora devuelve `true` mientras no se oye nada: cambió la
semántica del getter (antes `this.running`, que la pausa ponía en `false`).

**Agregá un campo explícito** junto a los otros campos privados de la clase (por ejemplo
al lado de `private trackActive = false;`):

```ts
  /** True while the BGM bus is up. `stopBgm()` fades it out; the recorded
   *  track keeps running underneath so an unpause resumes where it left off
   *  instead of rewinding. */
  private bgmAudible = false;
```

**Poné `this.bgmAudible = true;`** en los dos lugares donde el bus **sube**:
- en `startBgm()`, justo después de `if (!ctx || !bus || this.disposed) return;` (antes
  de la rama de la pista y antes de la del synth — sirve para las dos);
- en `switchBgmSource()`, cuando el bus se rampa hacia arriba.

**Poné `this.bgmAudible = false;`** en los dos lugares donde el bus **baja**:
- en `stopBgm()`;
- en `dispose()`.

**Reemplazá el getter `bgmPlaying` por:**

```ts
  /** True while the BGM transport is running AND audible. The recorded track
   *  keeps its source alive through a pause (the bus is what gets muted), so
   *  the bus state is what decides whether the BGM is "playing". */
  get bgmPlaying(): boolean {
    if (this.disposed) return false;
    if (!this.bgmAudible) return false;
    return this.trackActive ? this.track.playing : this.running;
  }
```

---

## F3 — Menor (click al cambiar de source): rampear antes de cortar

**Archivo:** `src/audio/TrackPlayer.ts`.

Hoy, cuando la fuente cambia (full ↔ loop: victoria, game-over, "Quitar"), el source
viejo se corta seco con `src.stop()` → **clic audible**. La pista tiene su propio
`GainNode`, así que el fix es un ramp de 30 ms sobre ese gain.

**Agregá la constante** al lado de `SEAM_FADE_S`:

```ts
/** Ramp applied when the source is swapped, so the cut does not click. */
const SOURCE_FADE_S = 0.03;
```

**En `play()`**, cambiá la línea que corta el source viejo:

```diff
-    if (this.source && this.sourceKind !== source) this.stopSource();
+    if (this.source && this.sourceKind !== source) this.stopSource(true);
```

**Reemplazá `stopSource()` por esta versión:**

```ts
  /**
   * Release the source. With `fade`, the gain ramps to zero first so a source
   * swap does not click.
   */
  private stopSource(fade = false): void {
    const src = this.source;
    const gain = this.gain;
    this.source = null;
    this.sourceKind = null;
    this.gain = null;
    if (!src) {
      if (gain) {
        try {
          gain.disconnect();
        } catch {
          /* already detached */
        }
      }
      return;
    }
    if (fade && gain && this.ctx) {
      const now = this.ctx.currentTime;
      try {
        gain.gain.cancelScheduledValues(now);
        gain.gain.setValueAtTime(gain.gain.value, now);
        gain.gain.linearRampToValueAtTime(0, now + SOURCE_FADE_S);
        src.stop(now + SOURCE_FADE_S);
        src.onended = () => {
          try {
            src.disconnect();
          } catch {
            /* already detached */
          }
          try {
            gain.disconnect();
          } catch {
            /* already detached */
          }
        };
        return;
      } catch {
        /* fall through to the hard stop */
      }
    }
    try {
      src.stop();
    } catch {
      /* already stopped */
    }
    try {
      src.disconnect();
    } catch {
      /* already detached */
    }
    if (gain) {
      try {
        gain.disconnect();
      } catch {
        /* already detached */
      }
    }
  }
```

**Y en el `stop()` público**, usá el fade también (el synth toma el relevo cuando la
pista se rompe, y ahí también puede haber clic):

```diff
   stop(): void {
     this.wanted = false;
-    this.stopSource();
+    this.stopSource(true);
   }
```

> Con `fade`, el source viejo sigue sonando 30 ms mientras entra el nuevo: es un
> crossfade corto, no un corte. `src.onended` dispara el `disconnect` de ambos.

---

## F4 — Menor: si el buffer de loop no se puede construir, el synth nunca entra

**Archivo:** `src/audio/TrackPlayer.ts`, método `prepare()`.

Si `buildLoop()` devolviera `null`, `ready` quedaría en `false` para siempre y
`decoding` en `true` eternamente, sin que el synth tome el relevo.

**En `prepare()`, dentro del `try`, cambiá el final del bloque por:**

```ts
        this.buffer = full;
        const loop = this.buildLoop(ctx, full, fade);
        if (!loop) throw new Error('loop buffer could not be built');
        this.loopBuffer = loop;
```

(El `throw` cae en el `catch` de abajo, que ya marca `failed` y llama `onFailure()`.
El orden de las dos líneas no importa, pero dejá la asignación del `full` **después**
de que el loop se construyó bien, así el `catch` lo limpia: si lo hacés al revés,
`this.buffer = null` en el catch igual lo borra, pero es más claro en este orden.)

---

## F5 — Menor: comentarios que todavía dicen "MP3" cuando el asset es Opus

Tres comentarios obsoletos (el asset es `OST/breathe-rave.opus`, codificado Opus 128k):

1. `src/audio/Synth.ts:339` — `// expands 6 minutes of MP3 into a ~139 MB float32 buffer, which takes a`
   → `// expands 6 minutes of Opus into a ~139 MB float32 buffer, which takes a`
2. `vite.config.ts:20` — `// The OST MP3 rides along inside the bundle as a data URI, which puts the`
   → `// The OST Opus rides along inside the bundle as a data URI, which puts the`
   Y la línea siguiente dice `// JS chunk at ~7.6 MB.` — el chunk real hoy mide ~9.0 MB
   (8 994 kB en el último build). Cambiala a `// JS chunk at ~9 MB.`
3. `src/assets.d.ts:6` — `* \`vite.config.ts\` precisely so the OST MP3 can ride along inside the`
   → `* \`vite.config.ts\` precisely so the OST Opus can ride along inside the`

**No toques** los otros "MP3" que sí son correctos: los de `tools/encode-ost.mjs` y los
del README (comparan formatos). `src/assets.d.ts:9` declara `declare module '*.mp3'`
— eso **déjalo**: es una declaración de módulo genérica y no molesta.

---

## NO HACER — el hallazgo "resume no restaura el bus"

Un revisor propuso cambiar `Game.ts:219` (`resume: () => this.setPhase('PLAYING')`) por
`resume: () => this.togglePause()`. **No lo hagas.**

Razón: el listener de teclado de `Game` (`bindUi()`, constructor) está registrado
**antes** que el del HUD (`hud.bind()`, en `start()`), así que para Enter/Escape el de
`Game` corre primero y ya reanuda con audio (`togglePause()` → `synth.startBgm()`).
El `a.resume()` del HUD queda como red de seguridad: el HUD lee `this.phase` de su
último frame (está desactualizado un frame), así que ve `PAUSED` y llama `a.resume()`
cuando la fase ya es `PLAYING` → `setPhase('PLAYING')` es un no-op inofensivo.

Cambiarlo a `togglePause()` **introduciría un bug nuevo**: el handler del HUD vería
`PAUSED` (desactualizado) y llamaría `togglePause()` con la fase ya en `PLAYING` →
pausaría de nuevo. O sea: pausa → reanuda → pausa. Dejalo como está.

---

## Verificación (obligatoria)

```powershell
Set-Location 'F:\AI\MM\void-hunter-3d'
npx tsc --noEmit
npx vite build
```

Y el probe de audio de la Task 1 (el script quedó en
`.superpowers/trash/_trash_tmp-audio-loop.mjs`; **copialo** de ahí a `tools/tmp-audio-loop.mjs`
para volver a correrlo, o escribí uno nuevo — el borrado está bloqueado):

```powershell
Copy-Item '.\.superpowers\trash\_trash_tmp-audio-loop.mjs' '.\tools\tmp-audio-loop.mjs' -Force
node .\tools\tmp-audio-loop.mjs
```

Los TRES momentos tienen que seguir dando lo mismo que antes del fix:

| Momento | `track.source` | `ready` | `playing` | `broken` |
|---|---|---|---|---|
| `title` | `"loop"` | `true` | `true` | `false` |
| `game` | `"full"` | `true` | `true` | `false` |
| `boss` | `"full"` | `true` | `true` | `false` |

`errors` debe ser `[]`.

**Además**, agregá al probe una comprobación del fix de F2: en el estado de pausa, el
getter `bgmPlaying` (o el `mode` del synth) tiene que seguir sonando el track pero el
juego tiene que quedar en pausa sin romper nada. Si el probe que tenés no expone
`bgmPlaying`, **no hace falta** agregarlo: con verificar que los tres momentos siguen
cumpliendo la tabla y que `errors` es `[]`, alcanza. Anotá en el reporte que el getter
no está expuesto por el probe.

Cerrá el servidor `vite preview` cuando termines.

---

## Reporte

**Agregá** al FINAL de `task-1-report.md` una sección:

```md
## Fix round 1/5

- F1 — <qué cambiaste, archivo:línea>
- F2 — <...>
- F3 — <...>
- F4 — <...>
- F5 — <...>

### Validation after the fix
- `npx tsc --noEmit` → exit 0, sin output
- `npx vite build` → exit 0
- probe → <salida literal de los tres momentos + errors>
```

**En el chat devolvé SOLO:** status, un resumen de una línea de los tests, y los concerns.
