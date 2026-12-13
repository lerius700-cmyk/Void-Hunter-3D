# Task 2

La política de retención de `artifacts/`

**Files:**
- Create: `tools/prune-artifacts.mjs`
- Modify: `tools/aim-check.mjs:32`, `tools/playtest.mjs:19`
- Modify: `docs/superpowers/progress.log`

**Interfaces:**
- Consumes: nada de otras tasks (es independiente ✓).
- Produces: `node tools/prune-artifacts.mjs` (dry-run ✓) y
  `node tools/prune-artifacts.mjs --apply` (borra ✓). El default de los dos harnesses
  pasa a escribir en `artifacts/` ✓.

- [ ] **Step 1: Creá `tools/prune-artifacts.mjs`**

```js
/**
 * Prune the verification artifacts.
 *
 * The capture directories are 99.9% PNG screenshots: 851 of them were 737 MB,
 * while the 70 `report.json` files — the numeric evidence of the gate — were
 * 0.24 MB. This keeps the report.json of EVERY run and the screenshots of the
 * three most recent ones, and prunes the rest.
 *
 * Dry-run by default: pass --apply to actually delete. A run whose newest file
 * is younger than MIN_AGE_MIN is never touched, so pruning while a playtest is
 * running is safe.
 *
 * Usage: node tools/prune-artifacts.mjs [--apply]
 */
import { readdir, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ARTIFACTS = path.join(ROOT, 'artifacts');

/** How many of the most recent capture runs keep their screenshots. */
const KEEP_RUNS = 3;

/** A run younger than this is considered in progress and is never pruned. */
const MIN_AGE_MIN = 10;

const apply = process.argv.includes('--apply');

const MB = 1048576;

async function filesOf(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = [];
  for (const e of entries) {
    if (!e.isFile()) continue;
    const p = path.join(dir, e.name);
    const s = await stat(p);
    files.push({ name: e.name, path: p, size: s.size, mtime: s.mtimeMs });
  }
  return files;
}

async function main() {
  let entries;
  try {
    entries = await readdir(ARTIFACTS, { withFileTypes: true });
  } catch {
    console.log('artifacts/ no existe — nada que podar.');
    return;
  }

  const runs = [];
  for (const e of entries) {
    if (!e.isDirectory()) continue;
    const dir = path.join(ARTIFACTS, e.name);
    const files = await filesOf(dir);
    if (files.length === 0) continue;
    const pngs = files.filter((f) => f.name.toLowerCase().endsWith('.png'));
    const hasReport = files.some((f) => f.name.toLowerCase().endsWith('report.json'));
    const newest = Math.max(...files.map((f) => f.mtime));
    runs.push({ name: e.name, files, pngs, hasReport, newest });
  }
  runs.sort((a, b) => b.newest - a.newest);

  const now = Date.now();
  const minAge = MIN_AGE_MIN * 60_000;
  const kept = [];
  const skipped = [];
  let pruneFiles = 0;
  let pruneBytes = 0;

  for (const r of runs) {
    const young = now - r.newest < minAge;
    if (r.pngs.length === 0) {
      skipped.push(`${r.name} (sin PNG)`);
      continue;
    }
    if (kept.length < KEEP_RUNS) {
      kept.push(r.name);
      if (young) skipped.push(`${r.name} (en curso, < ${MIN_AGE_MIN} min)`);
      continue;
    }
    if (young) {
      skipped.push(`${r.name} (en curso, < ${MIN_AGE_MIN} min)`);
      continue;
    }
    if (!r.hasReport) {
      skipped.push(`${r.name} (sin report.json — corrida fallida, se conserva)`);
      continue;
    }
    for (const f of r.pngs) {
      pruneFiles += 1;
      pruneBytes += f.size;
      if (apply) await rm(f.path, { force: true });
    }
  }

  console.log(
    `corridas: ${runs.length} · se conservan ${kept.length} con PNG · a podar: ${pruneFiles} PNG (${(pruneBytes / MB).toFixed(1)} MB)`,
  );
  for (const s of skipped) console.log(`  conserva ${s}`);
  console.log(
    apply
      ? `borrados ${(pruneBytes / MB).toFixed(1)} MB`
      : 'dry-run: no se borró nada (usá --apply)',
  );
}

await main();
```

- [ ] **Step 2: Cambiá el default de salida de los dos harnesses**

`tools/aim-check.mjs:32`:
```diff
-const OUT = process.argv[3] ?? 'aimcheck-out';
+const OUT = process.argv[3] ?? 'artifacts/aimcheck-out';
```

`tools/playtest.mjs:19`:
```diff
-const OUT = process.argv[3] ?? 'playtest-out';
+const OUT = process.argv[3] ?? 'artifacts/playtest-out';
```

> **Los dos harnesses resuelven `OUT` con `path.join` o con `mkdir` recursivo** ✓ — si
> `OUT` es relativo, queda relativo al cwd ✓ (la raíz del proyecto ✓ → `artifacts/…`
> ✓). Verificalo en el código antes de dar por hecho que el `mkdir` es recursivo ✓.

- [ ] **Step 3: El dry-run no borra nada**

```powershell
Set-Location 'F:\AI\MM\void-hunter-3d'
node tools/prune-artifacts.mjs
```

Esperado: imprime cuántas corridas hay, cuántas se conservan, cuántas PNG se podarían y
**"dry-run: no se borró nada (usá --apply)"** ✓. Verificá además que el peso de
`artifacts/` **no cambió** ✓.

- [ ] **Step 4: La poda real deja el peso objetivo**

```powershell
node tools/prune-artifacts.mjs --apply
(Get-ChildItem artifacts -Recurse -File | Measure-Object Length -Sum).Sum
```

Esperado: **< 52.428.800 bytes (50 MB)** ✓ y los `report.json` **intactos** ✓:

```powershell
(Get-ChildItem artifacts -Recurse -Filter 'report.json' | Measure-Object).Count
```

→ el mismo número de `report.json` que antes de la poda ✓.

- [ ] **Step 5: La gate sigue verde (el prune cambia dónde escriben los harnesses)**

```powershell
npx tsc --noEmit
npx vite build
node tools/aim-check.mjs "http://localhost:4173/?capture=1" artifacts/aimcheck-post-poda
node tools/playtest.mjs "http://localhost:4173/?capture=1" artifacts/playtest-post-poda
```

Esperado: 0 errores, 0 errores y **20/20 checks passed** ✓, y el playtest con **0
errores, 0 warnings** ✓.

> El preview server tiene que estar arriba (4173, o 4174 si está tomado ✓) y el
> `?capture=1` va en la URL ✓.

- [ ] **Step 6: Registrá el progreso**

```powershell
Add-Content -Encoding UTF8 -Path 'F:\AI\MM\void-hunter-3d\docs\superpowers\progress.log' -Value "task 2 artifacts retention policy complete, $(Get-Date -Format s)"
```

---
