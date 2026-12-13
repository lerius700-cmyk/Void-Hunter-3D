# CONTEXT.md — VOID HUNTER 3D

**Perfil SF/SM:** Full · **Schema:** `.synapse` 2.2.0

Este archivo es el **switch**: a dónde ir según lo que tengas que tocar. El mapa general
del proyecto (pila, comandos, reglas) está en `CLAUDE.md` — leé ése primero.

---

## Switch: "quiero cambiar X → mirá Y"

| Quiero… | Está en | Contexto |
|---|---|---|
| la lógica del juego (movimiento, disparos, enemigos, bosses) | `src/sim/World.ts` | las reglas puras: sin DOM, sin Three.js |
| el flujo de la partida, la pausa, el cursor, la cámara, los probes | `src/core/Game.ts` | el orquestador |
| el volumen, el mix, los SFX, el fallback del synth | `src/audio/Synth.ts` | 3 buses: música / efectos / master |
| la OST grabada (loop de 24 s, fades, decode) | `src/audio/TrackPlayer.ts` | 2 buffers desde un solo decode |
| el HUD (títulos, hints, popups, la pausa con los volúmenes) | `src/ui/Hud.ts` + `src/ui/hud.css` | el root del HUD es `pointer-events: none` |
| los cascos y las naves | `src/render/geometry/Hulls.ts` | 5 cascos del jugador + enemigos + bosses |
| la mira 3D | `src/render/Crosshair.ts` | sprite con textura procedural, rojo de la paleta |
| los colores y los temas | `src/core/palette.ts` | 64 colores, 6 temas |
| las constantes de juego | `src/core/settings.ts` | todo el balance numérico |
| **los checks del harness** | `tools/aim-check.mjs` | la gate del proyecto: 20 checks |
| las capturas y la evidencia | `tools/playtest.mjs` → `artifacts/` | 0 errores, 0 warnings |
| el HTML que abre el jugador | `tools/single-file.mjs` + `npm run single` | 9,5 MB autocontenido |
| **el repo, el remoto y el push** | `CLAUDE.md` (regla 2) + `git remote -v` | GitHub: `lerius700-cmyk/Void-Hunter-3D`, público, rama `main` |

### Las tres reglas que más se rompen

1. **El aim no se suaviza.** `World.ts` hace `p.aimDeg = atan2(-dx, dy)` sin
   interpolar. Si agregás un lerp ahí, se rompe el "zero latency" que pidió el usuario y
   el check `the aim snaps instead of easing` cae.
2. **Las balas no corrigen su rumbo.** La velocidad se escribe una sola vez, al
   dispararse. El misil (`style === 4`) **sí** homea, a propósito.
3. **El cursor del SO se oculta sólo mientras se vuela.** `MENU_PHASES` en `Game.ts`.
   En la pausa vuelve, porque los botones de volumen tienen que ser apuntables.

---

## Silos

Un silo = una carpeta que puede crecer sin tocar a las demás. Hoy hay siete:

| Silo | Ruta | Contenido |
|---|---|---|
| core | `src/core/` | orquestación, input, constantes, paleta |
| sim | `src/sim/` | las reglas del juego |
| render | `src/render/` | el dibujo (incluye la mira) |
| audio | `src/audio/` | el mixer y la OST |
| fx | `src/fx/` | partículas y explosiones |
| ui | `src/ui/` | el HUD |
| world | `src/world/` | reservado, sin uso |

---

## Última sesión (2026-12-13, repo en GitHub)

- **Hizo:** el proyecto **pasó a ser un repo git de verdad**. `git init -b main` +
  identidad local (`Lerius Dev <231614318+lerius700-cmyk@users.noreply.github.com>`,
  la noreply porque la cuenta tiene el email privado), `.gitattributes` + 
  `core.autocrlf=input` para que la regla de **LF en `src/` y `tools/`** sobreviva
  al checkout en Windows, primer commit `b82c394` (143 archivos, pack de 13,39 MiB) y
  push a `https://github.com/lerius700-cmyk/Void-Hunter-3D` (público, rama `main`),
  creado con el CLI `gh` ya autenticado como `lerius700-cmyk`.
- **Decisiones del usuario:** repo **público** (como `Void-Hunter` y
  `Stellar-Horizon`) y **HTML + OPUS versionados** (repo ~16 MB: se abre el juego sin
  build y la OST se puede re-encodear). El WAV master de 104 MB sigue fuera por la
  regla `OST/*.wav`.
- **Verificado:** `git ls-remote` y la API de GitHub confirman `refs/heads/main =
  b82c394` y los dos binarios en el remoto (`void-hunter-3d.html` 9 516 698 B,
  `breathe-rave.opus` 6 572 154 B). La **regla 2 del `CLAUDE.md` se reescribió**:
  el commit ahora es de git; el ledger (`progress.log` + `sessions/<plan>/progress.md`)
  sigue siendo el registro de sesión.
- **Quedó:** el `push` sigue siendo una acción visible — sólo cuando el usuario lo
  pida. No hay `LICENSE` ni CI en el repo todavía.

## Sesión anterior (2026-10-26/27, gstack-review + sf-sm-audit + wave de optimización)

- **core + sim + audio + ui + render:** objetivo: cerrar la revisión pre-landing
  (gstack) y las dos features del plan —loop de 24 s en los menús, control de volumen
  en la pausa— con la gate en verde | blockers: ninguno.
- **Hizo:** 12 auto-fixes del checklist de gstack + las 4 decisiones del usuario (el
  **dash con Shift volvió a funcionar** — estaba muerto desde antes de todo este
  trabajo; la sonda de debug quedó gateada con `?capture=1`; el crosshair pasó a usar
  `PALETTE.r`; y el harness pasó de 12 a **20 checks**). Auditado: **SF 2/12 · SM 3/13**
  (el proyecto no tenía estructura SF/SM) → reparado con este `CLAUDE.md`, este
  `CONTEXT.md` y el `.synapse`; la raíz quedó limpia (79 directorios de artefactos y 34
  logs movidos a `artifacts/`, 303 MB de trash fuera). Después, la wave de
  **optimización e higiene**: `artifacts/` de **737,3 MB a 24,69 MiB** (los 80
  `report.json` intactos), la regla `OST/*.wav` en el `.gitignore` (99,4 MB del master
  fuera del repo), y el `hideRest` **medido y descartado** (6,7 µs/frame = 0,08% del
  frame) con su benchmark como herramienta permanente. Verificado: **20/20 × 3 corridas**,
  `npm run aimcheck` 20/20, `npm run playtest` 0/0, HTML de 9 516 698 bytes.
- **Quedó:** el layout de los popups del HUD (optimización sin cobertura automática,
  decidida como deuda); el pico transitorio de `artifacts/` (~80 MB mientras la ventana
  de 60 min protege las corridas recientes); ningún check cubre el Shift (el dash se
  verificó a mano: tap → 30 u/s, hold → 20,6 u/s).

**Protocolo de reanudación:** para seguir, leé `CLAUDE.md` (las reglas), después
`docs/superpowers/sessions/2026-10-27-optimizacion-e-higiene/progress.md` (qué se
decidió y por qué) y corré la gate: `npm run aimcheck` (o `npx vite preview --port
4173` + `node tools/aim-check.mjs "http://localhost:4173/?capture=1" artifacts/aimcheck-continuacion`).
No hace falta que el usuario re-explique el caso.
