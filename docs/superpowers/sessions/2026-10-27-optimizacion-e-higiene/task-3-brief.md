# Task 3

Las reglas que hacen que la política no viva en el chat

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
