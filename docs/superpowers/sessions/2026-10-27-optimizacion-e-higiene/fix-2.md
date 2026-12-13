# Fix round 2 + Task 3 — la política final, el flake de la gate y las reglas

Contexto compartido: `brief-00-common.md`. Briefs: `task-1-brief.md`, `task-2-brief.md`,
`task-3-brief.md`. Reporte: `tasks-1-2-report.md`.

Tus dos fixes están bien ✓ (F1 podó las 8 carpetas manuales viejas ✓, F2 conservó los
PNG del playtest ✓, la gate 20/20 ✓, el playtest 0/0 ✓). Los dos pendientes que
reportaste están adjudicados ✓, y sumo la Task 3 ✓ (las reglas y la doc).

---

## F3 — La política pasa a "la última corrida de cada tipo"

**Archivo:** `tools/prune-artifacts.mjs`.

Tu diagnóstico es exacto ✓: los 50 MB del spec se derivaron de "3 corridas × ~15 MB"
(**3 en total** ✓) y F2 conservó **3 por tipo** ✓ → el piso real es ~61 MB ✓.

La resolución: la promesa que el spec hace **siempre** ✓ —"conservar la última corrida
de **cada** tipo (`aimcheck-*` y `playtest-*`)" ✓— es la que manda ✓ (está en la sección
"Qué se conserva, **siempre**" ✓) y es la que el jugador espera ✓. El "3 más recientes"
era una consecuencia aritmética de un objetivo de peso ✓ que ya no aplica ✓.

**`KEEP_RUNS` pasa a 1** ✓ y el criterio queda escrito en una línea ✓:

```js
/**
 * How many runs per type keep their screenshots. One: the LAST run of each
 * type is the current verifiable state, and the numeric history is in the
 * report.json files, which are never pruned.
 */
const KEEP_RUNS = 1;
```

Y actualizá el comentario del bloque de "conservar" ✓ (el que describe qué se conserva
por tipo ✓) para que diga "la última de cada tipo" ✓.

**Consecuencia esperada:** el piso de `artifacts/` baja a ~25 MB ✓ (1 `aimcheck-*` de
~10 MB ✓ + 1 `playtest-*` de ~15 MB ✓ + los JSON ✓) → el objetivo de **< 50 MB** del
spec se cumple en régimen ✓ (no sólo en el instante de la medición ✓).

## F4 — El flake de la gate: esperar a que exista la bala

**Archivo:** `tools/aim-check.mjs`, el bloque de los checks de rumbo.

El flake que viste ✓ (`shot n/a`, `fresh=false` ✓) es real y **pre-existente** ✓ (viene
del plan del 2026-10-24 ✓) pero lo dispara la carga de la máquina ✓: el press de 120 ms
no alcanza a que el juego procese el disparo cuando el rasterizador por software satura
la CPU ✓ → `debug.aim()` devuelve `shotDeg = null` ✓.

**El arreglo no es tocar la tolerancia** ✗ (es correcta ✓) ni el settle ✓: es **no
asumir** que la bala existe después de un tiempo fijo ✓.

En el bloque de los checks de rumbo, después de `await page.mouse.up();` (o donde
hagas el press), **esperá a que la bala exista** en vez de dormir:

```js
  // The shot has to have been processed by the game: under a saturated
  // renderer a fixed press can land between frames and the bullet does not
  // exist yet. Poll for it instead of assuming a duration is enough.
  await waitUntilChanged(
    async () => {
      const a = await page.evaluate(() => window.voidHunter?.debug?.aim?.() ?? null);
      return a && a.shotDeg !== null;
    },
    false,
    2000,
  );
```

(`waitUntilChanged` ya existe en el harness ✓ — lo agregaste vos en el plan del 2026-10-24 ✓.)

## Task 3 — Las reglas y la doc

**Archivos:** `.gitignore`, `CLAUDE.md`, `README.md`, y el **spec**
`docs/superpowers/specs/2026-10-27-optimizacion-e-higiene-design.md`.

**T3a — `.gitignore`**: agregá al final (literal ✓):

```gitignore
# The OST master is a SOURCE, not a build input: it is regenerated with
# `node tools/encode-ost.mjs`. The .opus next to it IS a build input (Vite
# inlines it as a data: URI), so it stays versioned.
OST/*.wav
```

**T3b — `CLAUDE.md`**: en la sección "### La gate", después del bloque de comandos ✓:

```markdown
> **La evidencia vive en `artifacts/`** (gitignoreado). Los `report.json` de cada
> corrida se conservan **siempre** (son la evidencia numérica de la gate); las
> capturas PNG, sólo de la **última corrida de cada tipo**. Para podar:
> `node tools/prune-artifacts.mjs` (dry-run) y `node tools/prune-artifacts.mjs --apply`.
```

Y en "## Las reglas (no negociables)", agregá la regla 10 ✓:

```markdown
10. **El master del OST no se versiona.** `OST/*.wav` (99,4 MB) es la fuente: se
    regenera con `node tools/encode-ost.mjs`. El `breathe-rave.opus` de al lado **sí**
    se versiona, porque el build lo inlinea como `data:` URI.
```

**T3c — `README.md`**, en la sección "## Tamaño" ✓ (junto al párrafo del OST ✓):

```markdown
El master `.wav` (99,4 MB) **no se versiona**: se regenera con
`node tools/encode-ost.mjs`. El `.opus` de 6,27 MB sí, porque el build lo embebe.

Las corridas de verificación escriben en `artifacts/` (gitignoreado). Los
`report.json` se conservan siempre; las capturas, sólo de la última corrida de cada
tipo: `node tools/prune-artifacts.mjs --apply` las poda.
```

**T3d — el spec**: corregí el número del objetivo ✓, que quedó viejo con F3 ✓. En la
sección "## 3. Política de retención", el criterio dice:

```
**Criterio (número objetivo):** conservar los PNG de las **3 corridas más recientes por
fecha de modificación** y podar los de las anteriores. Peso objetivo: **< 50 MB**
(3 corridas × ~15 MB + 0,24 MB de JSON ≈ 45 MB).
```

Reemplazálo por:

```
**Criterio (número objetivo):** conservar los PNG de la **última corrida de cada tipo**
(`aimcheck-*` y `playtest-*`) y podar los de las anteriores. Peso objetivo: **< 50 MB**
(1 `aimcheck-*` de ~10 MB + 1 `playtest-*` de ~15 MB + 0,24 MB de JSON ≈ 25 MB).
```

Y en la misma sección, la línea que describe qué se conserva siempre ✓ ("Los archivos de
la última corrida de cada tipo" ✓) queda como está ✓ (ahora es literalmente lo que hace
✓).

Y en "## 1. Veredicto por punto", la fila 1 dice "**Se hace**" con la cifra del peso ✓ →
actualizá la cifra al peso en régimen ✓ (~25 MB ✓).

---

## Verificación (obligatoria)

```powershell
Set-Location 'F:\AI\MM\void-hunter-3d'
npx tsc --noEmit
npx vite build
node tools/prune-artifacts.mjs            # dry-run: no borra nada
node tools/prune-artifacts.mjs --apply
(Get-ChildItem artifacts -Recurse -File | Measure-Object Length -Sum).Sum
(Get-ChildItem artifacts -Recurse -Filter 'report.json' | Measure-Object).Count
node tools/bench-hiderest.mjs
```

Esperado:
- El peso de `artifacts/` queda **< 52.428.800 bytes (50 MB)** ✓ (con F3, ~25 MB ✓).
- Los `report.json` **no pierden ninguno** ✓.
- El benchmark: ~6,7 µs/frame ✓.
- `tsc` y `build` limpios ✓.

Y la gate, con el flake cerrado ✓:

```powershell
node tools/aim-check.mjs "http://localhost:4173/?capture=1" artifacts/aimcheck-final
node tools/aim-check.mjs "http://localhost:4173/?capture=1" artifacts/aimcheck-final-2
node tools/aim-check.mjs "http://localhost:4173/?capture=1" artifacts/aimcheck-final-3
node tools/playtest.mjs "http://localhost:4173/?capture=1" artifacts/playtest-final
```

**Tres corridas seguidas de 20/20** ✓ (con el fix de F4, el flake de la bala no debería
volver ✓). Si alguna cae, **no** toques tolerancias: reportá el detalle ✓.

## Reporte

**Agregá** al final de `tasks-1-2-report.md` una sección `## Fix round 2 + Task 3` con
F3, F4, T3a-T3d y la evidencia ✓.

En el chat devolvé SOLO: status, resumen de una línea de los tests, y concerns.
