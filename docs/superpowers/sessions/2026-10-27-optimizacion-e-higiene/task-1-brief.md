# Task 1

El benchmark del `hideRest` (el ancla del punto 3)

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
