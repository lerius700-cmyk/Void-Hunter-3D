# Fix wave final — round 2 (1 cambio)

Contexto común: `brief-00-common.md`. Brief de la wave: `final-fix-brief.md`.
Reporte: `final-fix-report.md`.

La re-revisión de la wave dio **TODOS RESUELTOS** (12/12), pero destapó un defecto
**nuevo** que introdujeron los cambios de FW4: la tecla `f` y `Ctrl+M` las manejan los
dos handlers de teclado, y para que no se cancelen entre sí se les puso
`e.stopImmediatePropagation()`. Pero ese listener de `Game` está registrado **antes**
que el listener `unlock {once: true}` del audio, así que el gesto que se consume con
`stopImmediatePropagation()` **no** llega al unlock.

Consecuencias:

1. Si el primer gesto del usuario es `f` o `Ctrl+M`, el audio **no se desbloquea** con
   ese gesto: hay que hacer otro clic o teclas.
2. Peor: si el primer gesto es `Ctrl+M`, `synth.toggleMute()` deja `mutedFlag = true`
   **antes** de que exista el `AudioContext` → cuando el grafo se construye, el master
   arranca con `gain = 0` → **el juego queda mudo** hasta que el usuario vuelva a
   apretar `Ctrl+M`. Y como el handler del HUD se saltó, el cartel de SOUND no se
   refresca.

**La solución es mejor que un parche**: en vez de cortar la propagación, **dejá que cada
tecla la maneje un solo handler**. Las dos teclas en conflicto ya hacen exactamente lo
mismo en los dos lados, así que el HUD puede ser el único dueño:

- `f` → `Game` hace `postfxEnabled = !postfxEnabled; postfx.setEnabled(...)`;
  el HUD hace `togglePostFx()` → `postfxEnabled = !postfxEnabled; postfx.setEnabled(...)`.
  **Idéntico.**
- `Ctrl+M` → `Game` hace `synth.toggleMute()`; el HUD hace `toggleMute()` → lo mismo
  **y además refresca el cartel del HUD**, que es más correcto.

O sea: la solución es **borrar** esos dos bloques del handler de teclas de `Game` y
dejar que el HUD sea el dueño. Se cae el `stopImmediatePropagation` (y con él el
problema del unlock), y además el HUD queda avisando bien del mute.

---

## El cambio

**Archivo:** `src/core/Game.ts`, el handler `onKey`.

Borrá el bloque del mute:

```diff
-      if (k === 'm' && (e.ctrlKey || e.metaKey)) {
-        synth.toggleMute();
-        // The HUD toggles the mute on the same key.
-        e.stopImmediatePropagation();
-      }
```

y el del post-FX:

```diff
-      if (k === 'f') {
-        this.postfxEnabled = !this.postfxEnabled;
-        this.postfx.setEnabled(this.postfxEnabled);
-        // The HUD toggles the post-FX on the same key: let only one of them
-        // act, or the two toggles cancel out.
-        e.stopImmediatePropagation();
-      }
```

**No toques** el resto del handler: `p`/`Escape` → `togglePause()`, `Enter` →
`startRun()`/`togglePause()`, `c` → `rotateTheme()`, `1`-`5` → cambiar de nave.

**Por qué `c` no se toca**: el handler de `Game` rota el tema y el del HUD togglea la
línea de escaneo. Son **acciones distintas**, no el mismo toggle: las dos tienen que
pasar.

**Verificá** que en `Game.ts` no quede ningún `stopImmediatePropagation` (grep) y que
`toggleMute`/`togglePostFx` sigan arriving al HUD (no los borres de las acciones del
HUD: `toggleMute: () => {...}` y `togglePostFx: () => {...}` quedan como están).

> Nota: el README dice "Mute: `Ctrl` + `M`". Con este cambio el mute sigue_ando en
> `Ctrl+M` (el handler del HUD matchea `m` con o sin modificador) y además en `M` a
> secas, que era el comportamiento de antes de la wave. No cambies el README por esto.

---

## Verificación (obligatoria)

```powershell
Set-Location 'F:\AI\MM\void-hunter-3d'
npx tsc --noEmit
npx vite build
```

Con el preview arriba (4173 si está libre, si no 4174):

```powershell
node tools/aim-check.mjs "http://localhost:<PUERTO>/?capture=1" aimcheck-wave2
node tools/playtest.mjs "http://localhost:<PUERTO>/?capture=1" playtest-wave2
```

**Criterio:** aim-check **12/12** y playtest **0 errores, 0 warnings**.

**Comprobación específica del fix**: con un script Playwright corto, cargá la página,
hacé **un solo click** (sin teclas) y verificá que `window.voidHunter.debug.audio().ctx`
pasa a `'running'` — o sea, que el gesto desbloquea el audio. Y hacé lo mismo con un
único `Ctrl+M` como primer gesto: el audio tiene que quedar **en 'running' y NO
muteado** (`muted === false`), porque el `Ctrl+M` llega al HUD, que refresca el estado
correctamente (antes de este cambio el `mutedFlag` se comía el arranque).

Cerrá el servidor cuando termines.

---

## Reporte

**Agregá** al final de `final-fix-report.md` una sección `## Fix wave round 2` con el
cambio (archivo:línea), la salida de tsc/build/aim-check/playtest y el resultado de la
comprobación del unlock.

En el chat devolvé SOLO: status, resumen de una línea de los tests, y concerns.
