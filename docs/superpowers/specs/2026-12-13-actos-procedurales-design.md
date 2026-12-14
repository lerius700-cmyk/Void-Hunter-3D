# Acts procedurales + selector de dificultad — diseño

**Fecha:** 2026-12-13
**Estado:** aprobado por el usuario (alcance: 4 actos × 6 waves, 3 dificultades, cadena 100% procedural)
**Rama:** `main` · **Remoto:** `lerius700-cmyk/Void-Hunter-3D`

---

## 1. El problema

El juego tiene **un solo nivel**: 18 waves curadas a mano (`level1Waves()` en
`src/sim/World.ts:344-365`) y después los cuatro bosses **encadenados sin
descanso** (`World.ts:1344-1353`: al morir un boss entra el siguiente, sin waves
en medio). La partida dura ~6 minutos y termina. `stats.level` siempre vale 1.

Peor: el HUD miente. `Game.ts:736` asigna `s.level = this.world.waveNumber` (el
índice de wave) y `Hud.ts:937` lo pinta como `LEVEL ${s.level}`: el jugador ve
"LEVEL 1..18" cuando es una sola misión.

Y mientras tanto, el proyecto **ya tiene escrito el generador procedural de
niveles** y no lo usa: `buildLevelWaves()` (`src/sim/formations.ts:925-956`) es
una función completa, determinista, que escala la dificultad, cubre los siete
patrones de formación y respeta un presupuesto de naves — **sin un solo caller**
en todo `src/`.

Este diseño conecta ese generador, lo parte en actos con un boss al final de
cada uno, y agrega un selector de dificultad.

## 2. Decisiones (del usuario, 2026-12-13)

| Decisión | Valor | Por qué |
|---|---|---|
| Estructura de actos | **4 actos × 6 waves** (24 waves) | Un boss por acto: GOLIATH, HYDRA, PHANTOM, NEMESIS. Waves entre bosses. |
| Dificultad | **3 niveles: EASY / NORMAL / HARD** | Cantidad de enemigos + velocidad de formación. |
| Cadena | **100% procedural** | `level1Waves()` se retira; manda `buildLevelWaves()`. |
| Duración | ~12 min por run | 24 waves + 4 bosses. Consecuencia aceptada de 6 waves por acto. |

## 3. Arquitectura

### 3.1 El módulo nuevo: `src/sim/campaign.ts`

Es dueño de **qué se juega**. `World.ts` sigue siendo dueño de **cómo se
simula**. La frontera es un tipo, no una conversación.

```ts
export type Difficulty = 'easy' | 'normal' | 'hard';

export const DIFFICULTY_ORDER: readonly Difficulty[] = ['easy', 'normal', 'hard'];

export interface DifficultyProfile {
  /** Etiqueta para el HUD. */
  label: string;
  /** Multiplicador de naves por wave. */
  countScale: number;
  /** Multiplicador de velocidad de formación. */
  paceScale: number;
}

export const DIFFICULTIES: Record<Difficulty, DifficultyProfile> = {
  easy:   { label: 'EASY',   countScale: 0.75, paceScale: 0.85 },
  normal: { label: 'NORMAL', countScale: 1.0,  paceScale: 1.0  },
  hard:   { label: 'HARD',   countScale: 1.3,  paceScale: 1.15 },
};

/** Actos de la campaña. Uno por boss. */
export const ACTS = 4;
/** Waves por acto. */
export const WAVES_PER_ACT = 6;
/** Waves totales de la campaña. */
export const CAMPAIGN_WAVES = ACTS * WAVES_PER_ACT;   // 24
/**
 * Techo de seguridad del presupuesto de naves. NO es la perilla de dificultad:
 * la dificultad la pone `countScale`. Es un tope que impide que la cadena se
 * dispare por encima de lo previsto.
 */
export const CAMPAIGN_SHIP_BUDGET = 400;

export interface ActDef {
  /** 0..3. */
  index: number;
  /** El boss que cierra este acto. */
  bossId: BossId;
  /** Las 6 waves de este acto. */
  waves: WaveSpec[];
}

export interface Campaign {
  acts: ActDef[];
  /** Suma de `count` de todas las waves. */
  totalShips: number;
  /** Las 24 waves, para la máquina de waves. */
  waves: WaveSpec[];
}

/** Campaña determinista: función pura de (seed, difficulty). */
export function buildCampaign(seed: number, difficulty: Difficulty): Campaign;
```

### 3.2 La cadena se genera UNA vez y se parte en cuatro

Esto es lo que define la curva de dificultad y es fácil de hacer mal.

`buildLevelWaves(rng, 24, budget)` produce **una** cadena de 24 waves cuyo
escalón de dificultad `p = i / (n - 1)` va de 0 a 1 a lo largo de **toda** la
cadena. Al partirla en 4 actos de 6, el ramp queda repartido:

| Acto | Waves | `p` | Naves por wave (NORMAL) |
|---|---|---|---|
| 1 | 1-6 | 0,00-0,22 | ~4-6 |
| 2 | 7-12 | 0,22-0,48 | ~6-8 |
| 3 | 13-18 | 0,48-0,74 | ~8-11 |
| 4 | 19-24 | 0,74-1,00 | ~11-13 |

**El error a evitar:** generar 4 cadenas independientes de 6 waves cada una.
Cada una ramparía de 0 a 1 por dentro, así que cada acto **empezaría en fácil**
y la curva se vería como sierra: el acto 4 arrancaría tan suave como el acto 1.
Una sola cadena de 24, partida en cuatro, es lo que da una curva que sube.

El `ARCHETYPE_RAMP` del generador (`formations.ts:902-906`) ya codifica el
escalon de arquetipos (scout/cruiser al principio, heavy/kamikaze/sniper/turret/
carrier al final), que es la misma forma que tenía la lista curada.

### 3.3 RNG de campaña separado — determinismo real

`buildLevelWaves` consume draws del RNG. Las formaciones también lo hacen
(`createFormation` usa `rng` para spacing, speed y trayectorias de entrada). Si
la campaña se generara con `this.rng`, la cadena dependería de **cuántos draws
se gastaron antes** → la misma seed daría campañas distintas según el orden de
las llamadas. El determinismo que promete el juego sería mentira.

Solución: RNG propio derivado de la seed.

```ts
const campaignRng = new Rng(seed ^ 0x9e3779b9);
```

Con eso `buildCampaign(seed, difficulty)` es **función pura**: misma seed y
misma dificultad → misma campaña, siempre. Y el stream de la partida
(`this.rng`) queda intacto: generar la campaña no desplaza ni un draw de las
formaciones ni de los enemigos.

### 3.4 Dos parámetros opcionales nuevos (sin romper nada)

En `src/sim/formations.ts` se agregan **dos campos opcionales** a los objetos de
opciones que ya existen (no son parámetros nuevos: los dos objetos de opciones
ya aceptan campos opcionales, así que las llamadas actuales siguen
funcionando sin tocarlas). La dificultad se aplica:

- `countScale`: multiplica el conteo de naves **después** de dibujar el
  `rng.int(-1, 2)` — el draw se hace siempre, para que el stream del RNG no
  dependa de la escala.
- `paceScale`: multiplica la velocidad de la formación. El `pace` por
  arquetipo (`PACE_SCALE[archetype]`, `formations.ts:865`) se conserva: es la
  diferencia entre un carrier que lumber y un drone que dart — la difficulty
  escala por encima de eso, no lo reemplaza.

### 3.5 Dificultad: dos perillas multiplicativas, balance intacto

| | EASY | NORMAL | HARD |
|---|---|---|---|
| `countScale` | 0,75 | 1,0 | 1,3 |
| `paceScale` | 0,85 | 1,0 | 1,15 |
| Naves por wave (ramp completo) | ~3 → ~10 | ~4 → ~13 | ~5 → ~17 |
| Vidas / HP / cadencia de disparo | 3 / 30 / igual | 3 / 30 / igual | 3 / 30 / igual |

La dificultad es "**cuánto y qué tan rápido**", nunca "cuánto aguanto". El HP de
los enemigos, su cadencia de disparo, las vidas del jugador, las bombas y el
mix de audio quedan **exactamente como están**: `PLAYER_HP`, `PLAYER_LIVES`,
`ENEMY_CONFIGS[*].hp` y `ENEMY_CONFIGS[*].fireIntervalS` no se tocan.

### 3.6 Flujo de partida

```
TITLE (dificultad elegible) → BRIEFING → PLAYING
  ACTO 1: 6 waves → GOLIATH  → [banner "ACT 2"] → 6 waves → HYDRA
         → [banner "ACT 3"] → 6 waves → PHANTOM → [banner "ACT 4"]
         → 6 waves → NEMESIS → VICTORY
```

Donde hoy los cuatro bosses salen encadenados, ahora **cada acto tiene seis
waves antes de su boss**. Eso es lo que da el descanso que le faltaba al
run.

Máquina de estados por acto (dentro de `World`):

- `actIndex: number` — 0..3. Qué acto se está jugando.
- `waveIndex: number` — índice **global** de wave (0..23), como hoy.
- Al agotar las waves de un acto (`waveIndex >= (actIndex + 1) * WAVES_PER_ACT`)
  → `beginBoss()` con `BOSS_ORDER[actIndex]`.
- Al morir el boss → si `actIndex + 1 < ACTS`: `actIndex++`, `waveIndex =
  actIndex * WAVES_PER_ACT`, estado de wave a `intro` con un respiro corto,
  evento `actStart` (banner "ACT n" + subtítulo del boss siguiente). Si no:
  `VICTORY` + `SCORE.actClear`.

### 3.7 Dos correcciones de paso que caen solas

1. **`PERFECT_RUN_BONUS` (15.000)**: hoy se paga en `beginBoss()`, o sea en el
   **primer** boss — a un 25% de la partida. Con actos se paga al derrotar a
   NEMESIS (acto 4), que es cuando "perfect" significa algo.
2. **El HUD deja de mentir**: `LEVEL n` se reemplaza por `ACT n/4 · WAVE m/6`.
   `RunStats.level` se elimina y se agrega `RunStats.act`.

### 3.8 Persistencia

`localStorage['vh3d.difficulty']` — mismo patrón que el mix de volúmenes
(`vh3d.volumes`, `Game.ts:1055-1091`): `try`/`catch`, valor inválido → default
`normal`. Default de fábrica: **NORMAL**.

### 3.9 HUD

- **Línea de información** (donde hoy va `LEVEL n`): `ACT 2/4 · WAVE 3/6`. La
  seed sigue al lado.
- **Pantalla de título**: fila **DIFFICULTY** con tres botones (EASY / NORMAL /
  HARD), reusando el patrón de los toggles que ya existen (SOUND / POST-FX,
  `Hud.ts:585-587`): son botones DOM con `pointer-events: auto`, así que el
  layout y el cableado de `pointer-events` ya están resueltos.
- **Pie del título**: `BEST {score} · {DIFICULTAD}` — se va el `LEVEL` mentiroso.
- `HudState` cambia: se va `level: number`; entran `act`, `waveInAct`,
  `wavesPerAct`, `actsTotal`, `difficulty`.

### 3.10 Sonda de debug

Regla 9 del `CLAUDE.md`: la sonda se **agrega**, no se edita a mano para
"dejarlo como estaba". Se agregan tres funciones:

```ts
debug.setDifficulty(d: Difficulty): void   // cambia la dificultad (ver abajo)
debug.skipToAct(n: number): void           // arranca las waves del acto n
debug.campaign(): {                       // resumen de la cadena
  acts: number; wavesPerAct: number; totalShips: number;
  perAct: { bossId: string; ships: number; counts: number[] }[];
}
```

**Semántica de `setDifficulty`, sin ambigüedad:** fija la dificultad actual y la
persiste. La campaña se construye en `startRun`, así que **una partida en
curso no cambia**: el valor nuevo aplica a la próxima run. (El harness lo usa
justo así: fija la dificultad, arranca la run, y recién entonces lee
`debug.campaign()`.)

`debug.skipToBoss(index)` **se conserva** (lo usa `playtest.mjs` para capturar
bosses): ahora `index` es el índice de acto, así que `forceBoss(2)` = PHANTOM.

### 3.11 Gate: cinco checks nuevos

| Check | Qué prueba |
|---|---|
| `the campaign is deterministic for a seed` | misma seed + misma dificultad → misma cadena; seed distinta → cadena distinta |
| `the difficulty scales the wave budget` | EASY < NORMAL < HARD en naves totales, con la misma seed |
| `the HUD shows the act and the wave` | `ACT n/4 · WAVE m/6` honestos, y `LEVEL` no aparece |
| `the boss follows its act's waves` | agotadas las 6 waves del acto, entra el boss de ese acto |
| `the last act ends in victory` | derrotar al boss del acto 4 da `VICTORY` |

La gate queda en **25 checks** (20 actuales + 5).

## 4. Archivos tocados

| Archivo | Qué |
|---|---|
| `src/sim/campaign.ts` | **nuevo** — tipos, tabla de dificultad, `buildCampaign()` |
| `src/sim/formations.ts` | dos parámetros opcionales: `countScale`, `paceScale` |
| `src/sim/World.ts` | máquina de actos; `startRun(seed, difficulty)`; se retira `level1Waves()` y `TOTAL_SHIPS` |
| `src/sim/types.ts` | `RunStats.level` → `RunStats.act` |
| `src/core/settings.ts` | se retira `LEVEL1_TOTAL_SHIPS` (380: ya era stale, la cadena procedural no tiene total fijo) |
| `src/core/Game.ts` | dificultad + persistencia + `HudActions.setDifficulty` + `syncHud` + sonda |
| `src/ui/Hud.ts` | fila de dificultad en el título; etiquetas honestas |
| `src/ui/hudTypes.ts` | `HudState`: `level` → `act`/`waveInAct`/`wavesPerAct`/`actsTotal`/`difficulty` |
| `src/ui/hud.css` | estilo de la fila de dificultad (reusa el de los toggles) |
| `tools/aim-check.mjs` | los 5 checks nuevos |

**Fuera de alcance** (son otras unidades de trabajo, ya identificadas):
armas con munición, escudo del boss / lanza / láser de ojo, conectar los
powerups muertos (`bomb`/`ring`/`tech`/`slowmo`), `sub_boss`, i-frames del dash,
trail con daño, `LICENSE` + CI.

**Intocables:** el mix de audio (0,9 / 0,85 / 0,8 · laser 0,65), `PLAYER_HP`,
`PLAYER_LIVES`, `ENEMY_CONFIGS`, `BOSS_CONFIGS` (HP y umbrales de fase), la
paleta, los 7 patrones de formación, el crosshair, el aim instantáneo y el
rumbo fijo de las balas.

## 5. Riesgos

| Riesgo | Mitigación |
|---|---|
| **`buildLevelWaves()` nunca corrió en runtime**: puede tener un bug dormido (RNG, budget, counts) | el **primer** check de la gate es el de determinismo, antes de tocar el gameplay |
| La run pasa de ~6 a ~12 min | aceptado explícitamente por el usuario; 4 waves por acto son la salida (≈9 min) |
| Se pierde el tuning a mano de las 18 waves | la rampa procedural reproduce la forma general (arquetipos por escalón, patrón por wave), no la letra |
| `countScale` puede pasar el tope de `WAVE.maxEnemiesOnScreen` (24) | el clamp del generador ya existe; con HARD el máximo es ~17 |
| La campaign RNG consume draws ajenos | por eso el RNG es **propio** (§3.3): la cadena no depende del orden de llamadas |
| **El score por run sube**: 24 waves × `SCORE.waveClear` (5.000) = 120.000, contra 90.000 antes | el récord guardado en `vh3d.bestScore` con el balance viejo queda obsolete y se bate enseguida. No es un bug, pero el número guardado no significa nada hasta que se re-juegue |

## 6. Criterios de aceptación

1. `npx tsc --noEmit` → 0 errores.
2. `node tools/aim-check.mjs "file:///.../void-hunter-3d.html?capture=1" artifacts/aimcheck-actos`
   → **25/25**.
3. `npm run playtest` → 0 errores, 0 warnings.
4. `npm run single` + `npm run verify` → HTML autocontenido (1 `<script>`, 0 externos).
5. El HUD **no** muestra `LEVEL` en ninguna pantalla.
6. Misma seed + misma dificultad → misma campaña (invariante del check 1).
7. Los 4 bosses salen uno por acto, con waves entre ellos.
8. `git status` limpio salvo los archivos de esta feature; `src/` con LF.

## 7. Notas de implementación para quien lo ejecute

- `Game.startRun()` llama hoy a `this.world.startRun(this.seed)`; pasa a
  `startRun(this.seed, this.difficulty)`. La firma vieja se puede dejar como
  default `'normal'` para no romper al harness.
- `World.waveNumber` hoy devuelve `min(waveIndex + 1, waveDefs.length)`; con
  actos conviene exponer `actNumber`, `waveInAct` y `wavesPerAct` por separado
  y dejar `waveNumber` como el índice global (1..24).
- `Hud.ts` tiene dos lugares que muestran nivel: `fillTitle` (pie del título) y
  la línea de info en vivo. Los dos cambian.
- `HudActions` (`hudTypes.ts`) es donde vive el contrato de las acciones del
  HUD: `setDifficulty` se suma ahí y `Game.ts` lo implementa.
- El `bossIndex` de `World` desaparece: el índice de boss **es** el índice de
  acto (`BOSS_ORDER[actIndex]`). Una sola fuente de verdad.
