# Prompt — Especificación de optimización e higiene del proyecto `void-hunter-3d`

> Nivel: **°°°° ULTIMATE** (8 dimensiones + FMEA + Truth Anchors).
> Uso: pegar este prompt en el agente para que produzca **el spec** (no la
> implementación). Dimensiones 7 y 8 no son decorativas: son las que hacen que el spec
> sea verificable y no una lista de deseos.

---

## 📌 1. Contexto y rol

Sos un ingeniero senior de performance de juegos en navegador (Three.js + WebGL2 +
TypeScript), con experiencia en *frame budgets*, instancing deThree.js, Web Audio y
políticas de retención de artefactos de build.

Trabajás sobre **`F:\AI\MM\void-hunter-3d`**: un shmup vertical 3D (Three.js r160,
Vite 5, TypeScript 5.6, paso fijo a 120 Hz). **No tiene repo git** (el "commit" es una
línea en `docs/superpowers/progress.log`), **no tiene tests unitarios** (la gate es un
harness de Playwright de 20 checks) y **el borrado de archivos está bloqueado** (se usa
`Move-Item` o `mavis-trash`).

Contexto que ya está resuelto y **no hay que tocar**: el mix de audio (bus de música 0,9
· bus de efectos 0,85 · master 0,8 · laser 0,65), la pausa con tres volúmenes, el aim
instantáneo, las balas con rumbo fijo, la mira 3D y la sonda `window.voidHunter` gateada
con `?capture=1`.

## 🎯 2. Consulta / tarea

**Escribí un spec** (no código) para cerrar los tres puntos de optimización e higiene
que quedaron abiertos. El spec va en
`docs/superpowers/specs/2026-10-27-optimizacion-e-higiene-design.md` y tiene que
dejar cada punto en una de dos categorías explícitas: **"se hace, con este criterio de
aceptación"** o **"no se hace, y esta es la medición que lo demuestra"**.

Los tres puntos:

1. **`artifacts/` pesa 737 MB.** Son 115 entradas de corridas de verificación: **851 PNG
   = 736,9 MB (99,9% del peso)** y **70 `report.json` = 0,24 MB**. Los PNG son las
   capturas del playtest (≈15 MB por corrida) y los `report.json` son la evidencia
   numérica (los 20 checks con su detalle). Todo está gitignoreado ✓.
2. **`.gitignore` no cubre `OST/*.wav`.** El master de audio pesa 99,4 MB
   (`breathe Rave 4K Premaster.wav`); el `breathe-rave.opus` de 6,27 MB **sí tiene que
   quedar versionado** porque el build lo inlinea como `data:` URI. Hoy no hay repo git,
   pero el día que se inicialice uno se commitean los 99 MB del master.
3. **El `hideRest` del pool de balas.** En `src/render/FieldRenderer.ts:499-500` se
   estacionan **1.100 instancias por frame** (400 del jugador + 700 de los enemigos) con
   `setMatrixAt`, o sea 17.600 floats escritos aunque haya 3 balas vivas. La hipótesis
   era reemplazarlo por un *high-water mark*.

## ⚙️ 3. Especificaciones

**Restricciones del proyecto (no negociables):**
- Cero dependencias nuevas, cero assets binarios nuevos.
- Nada de `innerHTML`, nada de `eval`, nada de dependencias de runtime.
- Todo cambio al juego tiene que dejar la gate en verde: `npx tsc --noEmit` (0 errores),
  `npx vite build` (0 errores), `node tools/aim-check.mjs "<url>" artifacts/<dir>`
  (**20/20**) y `node tools/playtest.mjs "<url>" artifacts/<dir>` (**0 errores, 0
  warnings**). El `?capture=1` va en **todas** las URLs, también contra `file://`.
- PowerShell only. Sin `&&`, `ls -la`, `head`, `tail`, `grep`, `wc`.
- LF en `src/` y `tools/`.
- El spec no puede proponer borrar el `.opus` ni el WAV master: el primero lo necesita
  el build y el segundo es la fuente para re-codificar.

**Medición ya hecha (no la repitas, verificala si el spec la cita):** con un
micro-benchmark de 5.000 iteraciones de `hideRest(400)+hideRest(700)` sobre un
`THREE.InstancedMesh` real: **6,7 µs/frame**, o sea **0,08%** del presupuesto de
8.333 µs/frame a 120 FPS (0,8 ms de CPU por segundo). El candidato #3 **no vale la pena**
y el spec tiene que dejarlo explícitamente escrito, con la medición como razón, para
que nadie lo vuelva a "optimizar" en el futuro.

**Lo que el spec tiene que resolver, en detalle:**
- Una **política de retención** para `artifacts/`: qué se conserva (toda la evidencia
  numérica ✓) y qué se poda (las capturas viejas ✓), con el criterio explícito (por
  corrida, por plan o por antigüedad) y **dónde vive esa política** para que no viva
  sólo en el chat (un script en `tools/`, una regla en `CLAUDE.md`, o las dos).
- La **regla de `.gitignore`** correcta para `OST/` (ignorar el master, conservar el
  `.opus`) y si el spec propone además algún otro ajuste de `.gitignore` que la
  limpieza de la raíz dejó obsoleto.
- El **dictamen sobre el `hideRest`**, con la medición, y la decisión de si el
  micro-benchmark se vuelve una herramienta permanente (`tools/bench-*.mjs`) para que la
  medición sea reproducible por cualquiera.
- Si el spec debe tocar `src/` (spoiler: no debería) → si lo hace, tiene que Listar
  los archivos exactos y el criterio de aceptación medible.

## ✅ 4. Criterios de calidad

El spec está terminado y es aceptable si:
1. **Cada uno de los 3 puntos tiene un veredicto explícito** ("se hace" / "no se hace") y
   una razón con un dato, no una opinión.
2. **El punto 3 no queda como tarea abierta**: o dice "no se hace, 0,08% medido" con el
   benchmark como ancla, o propone el cambio con un criterio de aceptación medible.
3. **La política de retención tiene un número**: cuántos PNG se conservan y cuál es el
   peso objetivo de `artifacts/` después (la meta natural: **< 50 MB**).
4. **La regla de `.gitignore` deja el `.opus` dentro y el WAVmaster afuera**, y el spec
   dice por qué (el build lo necesita vs. la fuente para re-codificar).
5. **Ninguna tarea propuesta requiere dependencias nuevas ni tocar la lógica de juego.**
6. El spec nombra **los archivos exactos** que tocaría (o que NO tocaría, explícitamente).
7. Si el spec propone un script nuevo, dice **dónde vive, cómo se corre y qué salida
   produce** (comando + salida esperada).

## 📋 5. Formato de respuesta

**Entregá el spec completo**, en markdown, con esta estructura:

```markdown
# Especificación — Optimización e higiene de void-hunter-3d

**Fecha:** … · **Estado:** propuesta para revisión
**Contexto:** 1-2 párrafos (qué se optimizes y por qué ahora)

## 1. Veredicto por punto        (tabla: punto · veredicto · cifra que lo sostiene)
## 2. La medición del hideRest   (el método, la cifra, la conclusión)
## 3. Política de retención      (qué se conserva, qué se poda, el número objetivo, dónde vive)
## 4. Reglas de .gitignore        (las líneas exactas + por qué)
## 5. Archivos tocados            (tabla: archivo · qué cambia · por qué)
## 6. Verificación                (los comandos exactos y la salida esperada de cada uno)
## 7. Riesgos (FMEA)             (tabla: modo de falla · probabilidad · impacto · mitigación)
## 8. Fuera de alcance            (lo que explícitamente NO se toca, y por qué)
```

**No escribas código de implementación** más allá de las líneas literales de
`.gitignore` y del nombre/ubicación de los scripts propuestos. **No ejecutes nada**: el
spec se revisa antes de que exista un plan.

## 🧠 6. Conocimiento experto (patrones, anti-patrones, lecciones)

- **Instancing en Three.js:** `InstancedMesh.setMatrixAt` escribe 16 floats en un
  `Float32Array` contiguo; `instanceMatrix.needsUpdate = true` **sube el buffer entero**
  a la GPU (70 KB/frame con 1.100 instancias → 8,4 MB/s: irrelevante para el bus PCIe).
  El costo **de CPU** de estacionar 1.100 instancias es de ~6,7 µs (V8 vectoriza la
  copia): optimizearlo es ruido. **Anti-patrón:** "optimizar" sin medir; el
  `Float32Array` de backing es contiguo y la copia es secuencial.
- **Alta de agua (high-water mark) para pools:** es el patrón correcto cuando el pool
  crece mucho (decenas de miles) o cuando `setMatrixAt` es costoso (matrices
  compuestas, `Object3D.updateMatrixWorld` por instancia). Con pools de 1.100 y escrituras
  de 16 floats, es YAGNI.
- **Retención de artefactos:** los artefactos pesados (PNG, videos) se podan por
  antigüedad o por "últimas N corridas"; los **manifiestos de texto** (JSON, logs) se
  conservan siempre porque son baratos y son la evidencia. La política tiene que estar
  **versionada** (un script + una línea en el README/CLAUDE.md), no en la cabeza de
  alguien.
- **`.gitignore` y binarios grandes:** un master de audio sin versionar se regenera con
  `node tools/encode-ost.mjs`; el `.opus` inlineado es una **dependencia del build** y
  tiene que versionarse. Regla: *versioná los artefactos que el build consume, ignorá los
  que se regeneran*.
- **Gate sin tests unitarios:** cuando la gate es un harness de navegador, cualquier
  cambio de performance necesita un **contador observable** (un probe), no una
  medición de FPS: el FPS bajo SwiftShader no dice nada del hardware real.

## 📚 7. Research sintetizado (hechos verificados del repo)

- `src/render/FieldRenderer.ts:499-500` → `hideRest(pb, pi, 400)` y
  `hideRest(eb, ei, 700)`; `:649-652` → la función escribe `makeScale(0,0,0)` una vez
  y laplica `setMatrixAt` por instancia.
- `artifacts/`: 115 entradas · 851 PNG (736,9 MB) · 70 JSON (0,24 MB).
- `OST/`: `breathe Rave 4K Premaster.wav` (99,4 MB) + `breathe-rave.opus` (6,27 MB).
- `.gitignore` actual: `node_modules/`, `dist/`, `*.tsbuildinfo`, `playtest-*`,
  `aimcheck-*`, `*-out/`, `*-out.txt`, `artifacts/`, `.idea/`, `.vscode/`, `.DS_Store`,
  `.superpowers/`, `tools/tmp-*.mjs`.
- Micro-benchmark del `hideRest`: **6,7 µs/frame**, 0,08% del frame a 120 FPS.
- La gate: `tools/aim-check.mjs` con 20 checks (encuadre, playfield, enemigos, puntería,
  asentamiento, laser, rumbo de las balas ×2, crosshair, audio ×2, volúmenes ×2, buses,
  persistencia, storage corrupto, foco, clamp, snap del aim, errores de página).
- El proyecto ya tiene `CLAUDE.md` (mapa + reglas), `CONTEXT.md` (switch + última
  sesión), `.synapse` y `docs/superpowers/sessions/<plan>/` con el historial durable.
  **El spec tiene que encajar ahí**, no inventar una estructura nueva.

## 🛡️ 8. Validación integral (edge cases, checklist, FMEA)

**Edge cases a considerar explícitamente:**
- Podar PNGs **mientras un playtest está corriendo** (el harness escribe en
  `artifacts/`): la poda no puede tocar la corrida en curso.
- Un run fallido a mitad (sin `report.json`): ¿sobrevive o se poda?
- La salida del benchmark: ¿va a `artifacts/` (y entonces la poda lo toca) o a otro lado?
- Si el repo se inicializa mañana, el `.gitignore` tiene que cubrir también
  `node_modules/` y `dist/` ✓ (ya lo hace ✓) y **`artifacts/`** ✓ (ya ✓).
- El `.synapse` y el `CONTEXT.md` **no** se podan nunca (son el estado de la sesión ✓).

**FMEA del propio trabajo (3 filas mínimo):**

| Modo de falla | Prob. | Impacto | Mitigación |
|---|---|---|---|
| Podar la evidencia de una corrida que el ledger todavía referencia | media | el spec queda citando capturas que ya no existen | la poda conserva las últimas N corridas **y** los JSON; el ledger cita los `report.json`, no los PNG |
| Agregar `OST/*.wav` al `.gitignore` y que alguien lo suba a mano después | baja | 99 MB en el repo | el `.gitignore` no es una garantía: la regla del README ("el WAV se regenera con `tools/encode-ost.mjs`") va junto |
| "Optimizar" el `hideRest` y tocar el hot path por 0,08% | alta | regresión invisible en el render de balas | el spec deja la medición escrita; el benchmark queda como herramienta |

**Truth Anchors (cada afirmación técnica del spec lleva su comprobación):**
- `Select-String -Path 'src/render/FieldRenderer.ts' -Pattern 'hideRest'` → 2 llamadas.
- `node tools/bench-hiderest.mjs` (o el nombre que proponga el spec) → la cifra de µs.
- `Get-ChildItem artifacts -Recurse -Filter '*.png' | Measure-Object Length -Sum` → el peso.
- `git check-ignore OST/breathe-rave.opus` / `git check-ignore -v OST/*.wav` → las reglas.
- `node tools/aim-check.mjs "http://localhost:4173/?capture=1" artifacts/<dir>` → 20/20.

**Checklist antes de entregar:**
- [ ] Los 3 puntos tienen veredicto + cifra.
- [ ] El punto 3 tiene la medición y NO queda como tarea abierta.
- [ ] La política de retención tiene un número objetivo.
- [ ] Las líneas de `.gitignore` son literales (van a copiar y pegar).
- [ ] La tabla de archivos tocados es explícita.
- [ ] La sección de verificación tiene comando + salida esperada.
- [ ] La FMEA tiene 3 filas.
- [ ] Ningún punto quedó en "TBD" ni "a definir".
