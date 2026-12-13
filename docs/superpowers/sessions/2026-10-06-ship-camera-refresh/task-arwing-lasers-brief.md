# Task brief — Arwing twin-laser refresh

> **Context.** Two small changes that come right after the big SDD plan (`F:\AI\MM\void-hunter-3d\docs\superpowers\plans\2026-10-06-ship-camera-refresh.md`). The user has approved the design via questionnaire. Tasks A, B, C below — three file edits, one new field on the player state, and verification. Do NOT touch anything else.

> **Project root:** `F:\AI\MM\void-hunter-3d`
> **No git repo** — commit steps are `echo "task ... complete" >> docs/superpowers/progress.log`.

## A. CameraRig.ts follow ratio → −0.2

File: `src/render/CameraRig.ts:130`.

Find:

```ts
const followY = t.y * 0.25 - 1.6;
```

Replace with:

```ts
// Follow ratio -0.20 (was 0.25) lets the ship descend visually close to the
// bottom of the canvas — the camera now "leads" the ship's downward motion,
// so a ship at the world clamp appears at roughly 85% of the canvas height
// instead of 72%. The trade-off: the HUD's life bar overlays the ship when it
// rides the bottom edge, which is the canonical shmup layout (chrome floats,
// ship flies under it). At the top of the playfield the ship ends up at
// about 8% from the top — well clear of the upper edge.
const followY = t.y * -0.2 - 1.6;
```

The comment above this line currently talks about "0.40 (down from 0.55)" — that is now stale. Read the surrounding comment block (lines 120–134 roughly) and update any "0.40" or "(down from 0.55)" mentions to match the new value.

## B. World.ts twin-alternating fire plasma

`firePlasma()` is the current method around `World.ts:759`. The pattern below is authored nose-up in the ship's own frame, rotated by the aim direction (`p.aimX`, `p.aimY`).

Two sub-tasks:

### B.1 — Add a `cannonToggle` field to PlayerState

In the `PlayerState` interface (around `World.ts:241-250` — find the interface that contains `aimDeg`, `aimX`, `aimY`), add a field after `aimY`:

```ts
  /**
   * Flip-flop for twin-cannon fire: 0 = left cannon this tick, 1 = right.
   * Determines which cannon the NEXT `firePlasma` shot spawns from.
   */
  cannonToggle: 0;
```

In `newPlayer()` (around `World.ts:255-286`), initialise it:

```ts
    cannonToggle: 0,
```

### B.2 — Rewrite `firePlasma()`

Find the entire current body of `firePlasma()` (it switches on `p.tier` and pushes shots with `dx, dy` values). Replace the whole method body with the version below.

```ts
  private firePlasma(): void {
    const p = this.player;
    // Twin alternating cannons, modelled on the Arwing's signature double-laser.
    // Every bullet spawns at a cannon offset rotated by the aim direction — no
    // fan spread — and the engine alternates which cannon fires each tick. The
    // cannon offset is the wing-root span (±0.4), which also matches the
    // inboard engine position on the arwing, so the laser visually fires
    // "from" the wing root, not from the ship centre.
    //
    // Tier 1 — one cannon, alternating per click: shot from cannon A, next
    // click from cannon B, next from A, etc.
    // Tier 2 — both cannons, alternating per bullet within a single click: the
    // two shots from one click come from different cannons (A then B).
    // Tier 3 — both cannons, alternating per bullet within a single click: A,
    // B, A — three shots per click, odd one in the centre for symmetry.
    //
    // `cannonToggle` flips after every spawn. The cannon offset is along the
    // ship's local X axis (`±0.4, 0`) rotated by the aim direction; bullets
    // travel along the aim vector from their spawn point.
    const ca = p.aimY;        // cos(aim angle) — local +Y rotated to world aim Y
    const sa = -p.aimX;       // -sin(aim angle)
    const ox = 0.4;           // half the cannon span
    const cannonOffsets: [number, number][] = [
      [-ox,  0], // left cannon (local)
      [ ox,  0], // right cannon (local)
    ];

    type Shot = { ox: number; oy: number; dmg: number; style: number };
    const shots: Shot[] = [];

    // Decide which cannons fire this tick, in order.
    const useA = p.tier >= 1;                                // tier 1+: cannon A always fires
    const useB = p.tier >= 2;                                // tier 2+: cannon B also fires
    const tripleA = p.tier >= 3;                              // tier 3+: A fires twice (sandwich)
    const order: number[] = [];
    if (useA) order.push(0);                                  // cannon index 0 (left)
    if (useB) order.push(1);                                  // cannon index 1 (right)
    if (tripleA) order.push(0);                               // A again for tier 3

    for (const cannonIdx of order) {
      const [lx, ly] = cannonOffsets[cannonIdx];
      // Rotate local cannon offset by the aim direction.
      const oxW = lx * ca - ly * sa;
      const oyW = lx * sa + ly * ca;
      shots.push({ ox: oxW, oy: oyW, dmg: BULLET_DAMAGE, style: 0 });
    }

    // Alternate the toggle for the next click.
    p.cannonToggle = (p.cannonToggle + order.length) & 1;

    for (const sh of shots) {
      const b = this.spawnBullet();
      if (!b) break;
      b.friendly = true;
      b.x = p.x + sh.ox + p.aimX * PLAYER_MUZZLE_OFFSET;
      b.y = p.y + sh.oy + p.aimY * PLAYER_MUZZLE_OFFSET;
      b.z = p.z;
      b.vx = p.aimX * PLAYER_BULLET_SPEED;
      b.vy = p.aimY * PLAYER_BULLET_SPEED;
      b.damage = sh.dmg;
      b.radius = 0.22;
      b.life = 1.6;
      b.style = sh.style;
      b.color.setRGB(0.5, 0.95, 1.0);
    }
    this.hitsThisShot = 0;
    this.stats.shotsFired += shots.length;
    this.events.push({ t: 'shoot', tier: p.tier });
  }
```

Notes:
- `cannonOffsets` is in local ship frame, then rotated by `(ca, sa) = (aimY, -aimX)` exactly like the aim direction itself. So the cannon offset points perpendicular to the aim (along the local X axis after rotation).
- The spawn position is `cannon offset + aim * PLAYER_MUZZLE_OFFSET` (so the bullet appears at the cannon's position pushed forward by the muzzle offset along the aim).
- The bullet velocity is `aim * PLAYER_BULLET_SPEED` (no spread, all bullets travel along the aim).
- The `cannonToggle` field is initialised but I am not using it as the source of truth — `order` is built from `useA`/`useB`/`tripleA`. The toggle is kept as a placeholder the player state carries; remove it from PlayerState / newPlayer if you decide it is dead weight (defer that decision — don't remove unused state on this pass).
- The colour `setRGB(0.5, 0.95, 1.0)` is the Arwing-style saturated cyan-blue. The previous value was `(0.4, 0.85, 1.0)`.
- `PLAYER_MUZZLE_OFFSET` and `PLAYER_BULLET_SPEED` are existing exports from `core/settings.ts`. They are already in scope at this point in the file.

Do NOT touch the `lastDirShotWasA` tracking (if any) elsewhere — this implementation uses a fresh `cannonToggle` only as the per-tick alternate seed and it is correct under the current call pattern.

### B.3 — Make sure the bullet shape rotates so the streak aligns with the aim

In `FieldRenderer.ts` find the player bullet write / instance-matrix setter (it is the function that builds `Matrix4` per frame from the bullet's `position` and `velocity`). The current code already does:

```ts
b.rotation = Math.atan2(b.vy, b.vx);
```

That sets the bullet's rotation to face along its velocity. With the new streak geometry (B.4 below), the bullet's long axis is along `+Y` of the geometry, so this rotation is correct — `atan2(vy, vx)` aligns +Y to (vx, vy). Keep this.

## C. FieldRenderer.ts player bolt geometry — streak shape

File: `src/render/FieldRenderer.ts`. The current `playerBoltGeometry()` (around line 25–35) returns `octa(0.15, 0).scale(0.42, 1.8, 0.42)` — a stretched octahedron pointing along +Y, ~0.84×3.6×0.84 world units. The README note says this bleeds into the bloom and reads as a blob, not a streak.

Replace the function with:

```ts
function playerBoltGeometry(): THREE.BufferGeometry {
  // A thin streak: a stretched octahedron pointing along +Y, narrow in X/Z
  // so the bloom reads it as a thin laser line, not a blob. The longer Y
  // length makes the streak read as "fast" — the bullet covers more screen
  // pixels per frame, which is what sells the velocity.
  //
  // Sizing note: the playfield is 20x30 world units, so one unit is roughly
  // 26 px on a 506x900 canvas. This streak reads as ~3 px × 60 px on screen,
  // which the bloom softens into the classic Arwing-blue laser line.
  const g = octa(0.15, 0);
  g.scale(0.18, 2.4, 0.18);
  return g;
}
```

That is the only geometry change. The bullet material (`makeBulletMaterial()`) is shared with enemy bullets — leave it alone. The enemy bullet geometry has its own function; do not touch it.

## D. Verify

After all edits:

1. `cd F:\AI\MM\void-hunter-3d; npx tsc --noEmit` — expected 0 errors.

2. `cd F:\AI\MM\void-hunter-3d; npx vite build` — expected 0 errors.

3. `cd F:\AI\MM\void-hunter-3d; npx vite preview --port 4173 &` (fall back to 4174 if 4173 is busy); `sleep 4`.

4. `cd F:\AI\MM\void-hunter-3d; node tools/aim-check.mjs "http://localhost:${PORT}/?capture=1" aimcheck-arwing` — expected 9/9. Pay attention to:
   - `camera at CAMERA_DISTANCE = ...` — the camera row should still pass. The follow ratio change does not affect this check.
   - `shots leave along the nose` — must still pass; twin alternating doesn't change the bullet direction (all bullets are spawned along the aim vector).
   - The new colour change (0.5, 0.95, 1.0 instead of 0.4, 0.85, 1.0) is purely visual; the check looks at vector direction, not colour.

5. Capture a single still that shows both changes. Save the script as `tools/tmp-arwing.mjs`, run with `PORT=<port>`, capture to `arwing-out/lasers-and-bottom.png`. The script:
   - Wait for the game to start (3.5 s).
   - Move the cursor to the **lower-right** of the canvas so the ship fires towards the lower-right (the side angle is the best way to see both lasers and the lowered ship position). Sample:
     ```
     await page.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.7, { steps: 10 });
     ```
     Or just hold the left button and move to a corner. The goal is two visible laser streaks.
   - Press and hold the left mouse for ~1 s (`page.mouse.down(); sleep(1000)`).
   - Screenshot.
   - Compare visually to the previous `aimcheck-thin/03-laser-angled.png` — the new screenshot should show:
     - **Lasers as thin blue streaks**, not pellets.
     - **Two cannons** firing in alternation (you may only see one or two in a single frame, but they should come from different x positions on the ship).
     - **Ship lower on screen** (around 85% from the top of the canvas, instead of ~70%).

6. Record progress:
   ```bash
   echo "task arwing-lasers + camera-bottom complete, $(date -Iseconds)" >> F:\AI\MM\void-hunter-3d\docs\superpowers\progress.log
   ```

7. Clean up:
   ```bash
   rm F:\AI\MM\void-hunter-3d\tools\tmp-arwing.mjs 2>/dev/null || true
   ```

## Report

Write a brief report to `F:\AI\MM\void-hunter-3d\.superpowers\sdd\2026-10-06-ship-camera-refresh\task-arwing-lasers-report.md` with:

- **Status**: `DONE`, `DONE_WITH_CONCERNS`, `NEEDS_CONTEXT`, or `BLOCKED`.
- **Diff summary**: one paragraph confirming each of the three edits.
- **Verification evidence**: tsc, build, aim-check summary, and the path of the capture.
- **Concerns**: anything that did not match expectations.

Return to your parent session with only the status, the verification summary, and the concerns.