# Optimización e higiene de void-hunter-3d — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Podar los artefactos de verificación a un peso manejable, dejar el master del OST fuera del repo, y dejar escrita —con su medición— la decisión de **no** optimizar el `hideRest` del pool de balas.

**Architecture:** Dos herramientas nuevas en `tools/` (`bench-hiderest.mjs` y `prune-artifacts.mjs`), una línea de default en cada harness para que las corridas Again no ensucien la raíz, y las reglas de `.gitignore` + `CLAUDE.md` + `README.md` que hacen que la política viva versionada y no en el chat. **No se toca `src/`.**

**Tech Stack:** Node 20+ (ESM, `node:fs/promises`), Three.js r160 (sólo para el benchmark), PowerShell en Windows.

**Spec:** `docs/superpowers/specs/2026-10-27-optimizacion-e-higiene-design.md`

## Global Constraints

- **Windows + PowerShell only.** Nada de `&&`, `ls -la`, `head`, `tail`, `grep`, `wc`. Se usa `;`, `Get-ChildItem`, `Select-Object`, `Select-String`. Los patrones de regex van en comillas simples.
- **No hay repo git.** El "commit" de cada task es una línea en `docs/superpowers/progress.log`:
  ```powershell
  Add-Content -Encoding UTF8 -Path 'F:\AI\MM\void-hunter-3d\docs\superpowers\progress.log' -Value "task N <desc> complete, $(Get-Date -Format s)"
  ```
- **Borrar archivos está bloqueado** para los comandos del agente (`Remove-Item -Recurse` es rechazado). Para eliminar algo: `Move-Item` a `artifacts/` o `mavis-trash <ruta>` (papelera del sistema). **Los scripts de este plan sí borran archivos** (usan `fs.rm`) ✓ — es su propósito ✓, y por eso el dry-run es el default ✓.
- **Fin de línea LF** en `tools/` ✓.
- **Cero dependencias nuevas** ✓ (sólo `node:fs/promises`, `node:path`, `node:url` y `three` ✓ — este último ya es dependencia del proyecto ✓).
- **No se toca `src/`** ✗ — en particular, `src/render/FieldRenderer.ts` **no** se modifica ✓ (el punto 3 del spec queda documentado, no implementado ✓).
- **La gate tiene que quedar verde**: `npx tsc --noEmit` (0 errores), `npx vite build` (0 errores), `node tools/aim-check.mjs "<url>" artifacts/<dir>` (**20/20**) y `node tools/playtest.mjs "<url>" artifacts/<dir>` (**0 errores, 0 warnings**). El `?capture=1` va en **todas** las URLs, también contra `file://`.
- El peso objetivo de `artifacts/` después de podar: **< 50 MB** ✓.
- Las corridas más jóvenes de **10 minutos** no se tocan nunca ✓ (una poda no puede borrar la corrida en curso ✓).

---

### Task 1: El benchmark del `hideRest` (el ancla del punto 3)

**Files:**
- Create: `tools/bench-hiderest.mjs`
- Modify: `docs/superpowers/progress.log`

**Interfaces:**
- Consumes: nada (es una herramienta independiente ✓).
- Produces: `node tools/bench-hiderest.mjs` → imprime 4 líneas con la cifra de µs/frame y el
  porcentaje del frame a 120 FPS ✓. Lo usan la Task 2 (para confirmar la cifra) y la
  Task 3 (para citarla en los docs ✓).

- [ ] **Step 1: Creá `tools/bench-hiderest.mjs`**

```js
/**
 * Micro-benchmark of the bullet pool's `hideRest`.
 *
 * This file exists to settle one question and keep it settled: parking the
 * 1.100 unused instances of the bullet pools every frame is NOT a performance
 * problem. Measured on this machine: ~6.7 us per frame, 0.08% of a 120 FPS
 * budget. The pool's real cost is uploading the whole instanceMatrix buffer to
 * the GPU (70 KB/frame, ~8.4 MB/s), which happens with or without this.
 *
 * Run: node tools/bench-hiderest.mjs
 */
import * as THREE from 'three';

const PLAYER_POOL = 400;
const ENEMY_POOL = 700;
const ITERATIONS = 5000;
const TARGET_FPS = 120;

const pb = new THREE.InstancedMesh(
  new THREE.PlaneGeometry(1, 1),
  new THREE.MeshBasicMaterial(),
  PLAYER_POOL,
);
const eb = new THREE.InstancedMesh(
  new THREE.PlaneGeometry(1, 1),
  new THREE.MeshBasicMaterial(),
  ENEMY_POOL,
);
const m = new THREE.Matrix4();

/** The exact pattern of `hideRest` in src/render/FieldRenderer.ts. */
function hideRest(mesh, from, to) {
  m.makeScale(0, 0, 0);
  for (let i = from; i < to; i++) mesh.setMatrixAt(i, m);
}

const t0 = performance.now();
for (let k = 0; k < ITERATIONS; k++) {
  hideRest(pb, 3, PLAYER_POOL);
  hideRest(eb, 1, ENEMY_POOL);
}
const t1 = performance.now();

const usPerFrame = ((t1 - t0) / ITERATIONS) * 1000;
const budgetUs = 1e6 / TARGET_FPS;

console.log(
  `hideRest(${PLAYER_POOL})+hideRest(${ENEMY_POOL}): ${usPerFrame.toFixed(1)} us/frame`,
);
console.log(`presupuesto a ${TARGET_FPS} FPS:      ${budgetUs.toFixed(0)} us/frame`);
console.log(`peso:                       ${((usPerFrame / budgetUs) * 100).toFixed(3)} % del frame`);
console.log(
  `a ${TARGET_FPS} FPS son ${((usPerFrame * TARGET_FPS) / 1000).toFixed(2)} ms de CPU por segundo`,
);
```

- [ ] **Step 2: Corré el benchmark**

```powershell
Set-Location 'F:\AI\MM\void-hunter-3d'
node tools/bench-hiderest.mjs
```

Esperado (los números pueden variar ±20% según la máquina):

```
hideRest(400)+hideRest(700): 6.7 us/frame
presupuesto a 120 FPS:      8333 us/frame
peso:                       0.080 % del frame
a 120 FPS son 0.80 ms de CPU por segundo
```

**Si la cifra sale en otro orden de magnitud** (>100 µs/frame), no sigas: reportá el
número real, porque invalidaría la decisión del spec ✓.

- [ ] **Step 3: Registrá el progreso**

```powershell
Add-Content -Encoding UTF8 -Path 'F:\AI\MM\void-hunter-3d\docs\superpowers\progress.log' -Value "task 1 hideRest benchmark tool complete, $(Get-Date -Format s)"
```

---

### Task 2: La política de retención de `artifacts/`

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

### Task 3: Las reglas que hacen que la política no viva en el chat

**Files:**
- Modify: `.gitignore`
- Modify: `CLAUDE.md`
- Modify: `README.md`
- Modify: `docs/superpowers/progress.log`

**Interfaces:**
- Consumes: la Task 1 (la cifra del benchmark ✓) y la Task 2 (el script y el default
  de los harnesses ✓).
- Produces: las tres reglas versionadas ✓ (el `.gitignore` ✗, la línea de `CLAUDE.md` ✓
  y la del README ✓).

- [ ] **Step 1: Agregá la regla del master del OST al `.gitignore`**

Al final de `F:\AI\MM\void-hunter-3d\.gitignore`:

```gitignore
# The OST master is a SOURCE, not a build input: it is regenerated with
# `node tools/encode-ost.mjs`. The .opus next to it IS a build input (Vite
# inlines it as a data: URI), so it stays versioned.
OST/*.wav
```

**No toques ninguna otra línea** ✓ (las reglas `aimcheck-*/` y `playtest-*/` siguen
sirviendo: son la red de seguridad para un directorio de nivel raíz ✓).

- [ ] **Step 2: La línea de política en `CLAUDE.md`**

En `CLAUDE.md`, en la sección "### La gate", después del bloque de comandos, agregá:

```markdown
> **La evidencia vive en `artifacts/`** (gitignoreado). Son 99,9% capturas PNG: los
> `report.json` de cada corrida se conservan **siempre** (son la evidencia numérica de
> la gate) y las capturas sólo de las **3 corridas más recientes**. Para podar:
> `node tools/prune-artifacts.mjs` (dry-run) y `node tools/prune-artifacts.mjs --apply`.
```

Y en la sección "## Las reglas (no negociables)", agregá una regla 10:

```markdown
10. **El master del OST no se versiona.** `OST/*.wav` (99,4 MB) es la fuente: se
    regenera con `node tools/encode-ost.mjs`. El `breathe-rave.opus` de al lado **sí**
    se versiona, porque el build lo inlinea como `data:` URI.
```

- [ ] **Step 3: La línea del README**

En `README.md`, en la sección "## Tamaño" (después del párrafo que describe el OST),
agregá:

```markdown
El master `.wav` (99,4 MB) **no se versiona**: se regenera con
`node tools/encode-ost.mjs`. El `.opus` de 6,27 MB sí, porque el build lo embebe.
```

Y en la misma sección, después del párrafo de los artefactos, agregá:

```markdown
Las corridas de verificación escriben en `artifacts/` (gitignoreado). Los
`report.json` se conservan siempre; las capturas, sólo las 3 corridas más recientes:
`node tools/prune-artifacts.mjs --apply` las poda.
```

> Si el README no tiene un párrafo sobre los artefactos, agregá el texto después del
> que describe `OST/breathe-rave.opus` ✓ — el lugar importa sólo para que el texto
> quede junto al del OST ✓.

- [ ] **Step 4: Verificá las reglas**

```powershell
Set-Location 'F:\AI\MM\void-hunter-3d'
Select-String -Path '.gitignore' -Pattern 'OST/\*\.wav'
Get-Content 'CLAUDE.md' -Encoding UTF8 | Select-String -Pattern 'prune-artifacts'
Get-Content 'README.md' -Encoding UTF8 | Select-String -Pattern 'prune-artifacts|encode-ost'
```

Esperado: 1 coincidencia en cada archivo ✓.

- [ ] **Step 5: La verificación final completa**

```powershell
npx tsc --noEmit
npx vite build
npm run single
npm run verify
node tools/aim-check.mjs "http://localhost:4173/?capture=1" artifacts/aimcheck-final
node tools/aim-check.mjs "file:///F:/AI/MM/void-hunter-3d/void-hunter-3d.html?capture=1" artifacts/aimcheck-final-single
node tools/playtest.mjs "http://localhost:4173/?capture=1" artifacts/playtest-final
```

Esperado: tsc y build limpios ✓ · `npm run verify` OK ✓ · **20/20** en `http://` **y** en
`file://` ✓ · playtest **0 errores, 0 warnings** ✓.

- [ ] **Step 6: Registrá el progreso**

```powershell
Add-Content -Encoding UTF8 -Path 'F:\AI\MM\void-hunter-3d\docs\superpowers\progress.log' -Value "task 3 gitignore + docs rules complete, $(Get-Date -Format s)"
```

---

## Self-review

- **Cobertura del spec:** §2 (la medición) → Task 1 ✓ · §3 (la política) → Task 2 ✓ ·
  §4 (el `.gitignore`) → Task 3 ✓ · §5 (los archivos tocados) → las 3 tasks ✓ ·
  §6 (la verificación) → Task 2 Step 5 + Task 3 Step 5 ✓ · §7 (la FMEA) → las reglas
  de seguridad del script (Task 2 Step 1) ✓ · §8 (fuera de alcance) → el Global
  Constraints "No se toca `src/`" ✓.
- **Placeholders:** ninguno ✓ (cada step tiene el código o el comando literal ✓).
- **Consistencia de tipos:** `KEEP_RUNS = 3` y `MIN_AGE_MIN = 10` aparecen en el script
  ✓ y coinciden con los criterios del spec ✓ · los nombres `bench-hiderest.mjs` y
  `prune-artifacts.mjs` son los mismos en los tres archivos que los nombran ✓ ·
  `artifacts/aimcheck-out` y `artifacts/playtest-out` coinciden con el spec ✓.
- **Riesgo conocido:** el `rm` del script borra archivos de verdad ✓ → por eso el
  dry-run es el default ✓ y las corridas recientes están excluidas ✓.
