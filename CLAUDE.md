# VOID HUNTER 3D — mapa del proyecto

**Perfil SF/SM:** Full

Shmup vertical 3D en Three.js. Es la **reescritura** del VOID HUNTER 2D de pygame
(`F:\AI\MM\void-hunter`, un proyecto aparte): este repo no comparte código con él, sólo
la idea y la paleta.

Este archivo es el **punto de entrada L1**: qué es el proyecto, cómo se trabaja en él y
qué reglas no se negocian. Para el estado de la última sesión, ver `CONTEXT.md`.

---

## El mapa del edificio

```
src/            el juego (33 archivos TypeScript)
  core/         Game (orquestación), Input, settings (constantes), palette
  sim/          World (la simulación), types, formations, paths
  render/       FieldRenderer, EntityView, geometry/ (los cascos), Crosshair
  audio/        Synth (SFX + bus), TrackPlayer (la OST grabada)
  fx/           partículas, explosiones, debris
  ui/           Hud (DOM+CSS), hudTypes
  world/        (reservado)
tools/          los harnesses y las utilidades (ver abajo)
docs/           specs, plans y el historial de sesiones
OST/            el master de audio (WAV) + el Opus inlineado
artifacts/      la evidencia de las corridas (gitignored)
```

### Las piezas que hay que conocer antes de tocar nada

| Archivo | Qué es | Ojo con |
|---|---|---|
| `src/core/Game.ts` | el orquestador: input → sim → render, los probes de debug, el cursor, el crosshair | es el archivo más grande; el `debug` sólo se expone con `?capture=1` |
| `src/sim/World.ts` | las reglas puras del juego: movimiento, disparos, enemigos, bosses | sin dependencias del DOM ni de Three.js (salvo tipos) |
| `src/audio/Synth.ts` | el mixer: 3 buses (música / efectos / master), los SFX sintetizados | **el laser vive en el bus de efectos** y su atenuación está congelada contra el default |
| `src/audio/TrackPlayer.ts` | la OST grabada: 2 buffers (completo + loop de 24 s) | el decode ocurre al cargar el módulo, no en el gesto del usuario |
| `src/ui/Hud.ts` | el HUD en DOM (títulos, hints, popups, la pausa) | los `pointer-events` hay que re-suscribirlos: el root es `none` |
| `tools/aim-check.mjs` | **la gate**: 20 checks numéricos del juego | el harness es el test suite del proyecto |
| `docs/superpowers/` | specs, plans y el historial de las sesiones | `progress.log` es append-only |

---

## Cómo se trabaja

```powershell
npm install                 # la primera vez (node_modules no está en la carpeta)
npm run dev                 # http://localhost:5173
npx tsc --noEmit            # typecheck (0 errores, sin output)
npx vite build              # build de producción
npm run single              # regenera void-hunter-3d.html (single-file)
npm run verify              # confirma que el HTML quedó autocontenido
```

### Git

```powershell
git add -A; git commit -m "task N <desc>"   # commit local (nunca push sin pedido)
git push origin main                        # sólo con pedido explícito del usuario
```

Rama `main`, remoto `origin` = GitHub. `core.autocrlf=input` + `.gitattributes`
mantienen **LF** en `src/` y `tools/` también en Windows (regla 4).

### La gate

**El proyecto no tiene tests unitarios: la gate es el harness de Playwright.**

```powershell
# 1. el preview (el puerto 4173 puede estar tomado: usá 4174)
npx vite preview --port 4173

# 2. los checks (SIEMPRE con la URL explícita y la salida en artifacts/)
node tools/aim-check.mjs "http://localhost:4173/?capture=1" artifacts/aimcheck-<nombre>
node tools/playtest.mjs "http://localhost:4173/?capture=1" artifacts/playtest-<nombre>

# 3. contra el HTML autocontenido (el ?capture=1 es OBLIGATORIO: sin él no
#    hay sonda de debug y los checks caen por null)
node tools/aim-check.mjs "file:///F:/AI/MM/void-hunter-3d/void-hunter-3d.html?capture=1" artifacts/aimcheck-<nombre>
```

> **La evidencia vive en `artifacts/`** (gitignoreado). Los `report.json` de cada
> corrida se conservan **siempre** (son la evidencia numérica de la gate); las
> capturas PNG, sólo de la **última corrida de cada tipo**. Para podar:
> `node tools/prune-artifacts.mjs` (dry-run) y `node tools/prune-artifacts.mjs --apply`.

Los 20 checks del `aim-check` cubren: encuadre de la cámara, el playfield entero en
cuadro, los enemigos mirando abajo, la puntería, el asentamiento de la nave, el haz
del laser, **el rumbo fijo de las balas**, el crosshair, **el mix de audio y la OST**,
**los tres volúmenes de la pausa**, el bus con los niveles que el jugador puso, la
persistencia tras recargar, un `localStorage` corrupto, el puntero fuera del canvas y el
snap del aim.

`playtest` juega sola y saca capturas: **0 errores y 0 warnings** es el piso.

**Cada cambio que toque el juego tiene que dejar la gate en verde.** Si un check nuevo
resulta flaky, el arreglo es el **settle**, no la tolerancia.

---

## Las reglas (no negociables)

1. **Windows + PowerShell only.** Nada de `&&`, `ls -la`, `head`, `tail`, `grep`, `wc`.
   Se usa `;`, `Get-ChildItem`, `Select-Object`, `Select-String`. Los patrones de regex
   van en comillas simples.
2. **Repo git en GitHub.** `origin` = `https://github.com/lerius700-cmyk/Void-Hunter-3D`
   (público, rama `main`). El "commit" ahora es un commit de verdad:
   ```powershell
   git add -A; git commit -m "task N <desc>"
   ```
   El ledger por sesión **sigue existiendo** (`docs/superpowers/progress.log`,
   append-only, y `docs/superpowers/sessions/<plan>/progress.md`): el ledger cuenta
   la historia, el commit guarda el diff. El `push` es una acción visible: sólo
   cuando el usuario lo pida.
3. **Borrar archivos está bloqueado** por la política local. Para eliminar algo:
   `Move-Item` a `artifacts/` o usar `mavis-trash <ruta>` (movido a la papelera del
   sistema).
4. **Fin de línea LF** en todo `src/` y `tools/` (la única excepción histórica era
   `src/fx/Debris.ts`, que ya no se toca).
5. **Cero dependencias nuevas** y cero assets binarios nuevos salvo que se pida
   explícitamente. La textura del crosshair es procedural.
6. **El mix por defecto es sacred:** bus de música 0,9 · bus de efectos 0,85 · master
   0,8 · laser `0.65/0.85` (→ 0,65). Los controles de volumen arrancan en esos
   valores; el jugador los cambia desde la pausa y se guardan.
7. **`?capture=1` es lo que habilita la sonda** `window.voidHunter`. Sin ese flag el
   HTML que abre el jugador no la expone (a propósito).
8. **El cursor del SO se oculta sólo mientras se vuela** (`MENU_PHASES` en `Game.ts`).
   En la pausa y en los menús vuelve, porque ahí hay botones que hay que apuntar.
9. **La sonda de debug no se edita a mano para "dejarlo como estaba":** si un check
   nuevo necesita un dato nuevo, se agrega al probe y el check lo lee.
10. **El master del OST no se versiona.** `OST/*.wav` (99,4 MB) es la fuente: se
    regenera con `node tools/encode-ost.mjs`. El `breathe-rave.opus` de al lado **sí**
    se versiona, porque el build lo inlinea como `data:` URI.

---

## Dónde está cada cosa

- **Qué se decidió y por qué:** `docs/superpowers/sessions/<plan>/progress.md` (el
  ledger de cada plan) y el `docs/superpowers/plans/` + `specs/` correspondientes.
- **La evidencia de las corridas:** `artifacts/` (las capturas y los `report.json`).
- **La auditoría de estructura:** `docs/audit/2026-10-26-sf-sm-audit.md`.
