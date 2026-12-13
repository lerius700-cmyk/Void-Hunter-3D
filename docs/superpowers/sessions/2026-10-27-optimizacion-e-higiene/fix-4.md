# Fix wave — round 4 (1 línea)

**Archivo:** `tools/aim-check.mjs`, el poll de F4 (línea ~427).

**El hallazgo.** La re-revisión de round 3 dio TODOS RESUELTOS ✓, con un residuo de
severidad baja: el poll desreferencia `before.shotsFired` sin guarda de null ✗ (el resto
del harness usa `!!before` ✓). Si la sonda desapareciera (el juego roto ✗), el harness
tiraría un **TypeError** en vez de reportar un FAIL ✗ → se pierde el `report.json` ✗ y
con él la evidencia de los otros 19 checks ✗.

**El fix (una línea).** En el poll de F4:

```diff
-        return !!a && a.shotsFired > before.shotsFired && a.shotDeg !== null;
+        return !!a && !!before && a.shotsFired > before.shotsFired && a.shotDeg !== null;
```

Eso alcanza: con `before` ausente, el poll nunca da por buena la bala ✗ → expira por el
timeout ✗ y el check reporta FAIL ✓ (que es lo correcto ✗).

**No toques nada más** ✗ — ni tolerancias ✗, ni el settle ✗, ni el `src/` ✗.

---

## Verificación (obligatoria)

```powershell
Set-Location 'F:\AI\MM\void-hunter-3d'
npx tsc --noEmit
npx vite build
node tools/aim-check.mjs "http://localhost:4173/?capture=1" artifacts/aimcheck-round4
node tools/aim-check.mjs "http://localhost:4173/?capture=1" artifacts/aimcheck-round4-2
```

Esperado: **20/20** en las dos corridas ✓ · tsc y build limpios ✓.

## Reporte

Agregá al final de `tasks-1-2-report.md` una sección `## Fix wave round 4` con el cambio
y la evidencia ✓.

En el chat devolvé SOLO: status, resumen de una línea de los tests, y concerns.
