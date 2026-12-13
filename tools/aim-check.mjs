/**
 * VOID HUNTER 3D — aiming / framing / enemy-facing check.
 *
 * The general playtest (`playtest.mjs`) proves the game RUNS. This one proves
 * the specific behaviours that carry a number a screenshot cannot show:
 *
 *   1. the camera dollied back far enough to frame the whole playfield
 *   2. enemy ships face DOWN the screen (nose toward the player), not tail-first
 *   3. the player's nose tracks the pointer
 *   4. the shots keep the heading they were fired with, and match the aim when
 *      the cursor is still
 *   5. the spatial crosshair sits on the mouse
 *   6. the audio mix is the one we asked for (sfx -15%, laser -35%) AND the
 *      recorded OST is the source actually playing (24 s loop on the title,
 *      full track in game)
 *   7. the pause screen's three volume rows move the level, repaint the HUD and
 *      survive a reload (all six buttons, not just one)
 *   8. the applied bus gains match the levels the player set
 *
 * The expected aim angle is recomputed HERE from the pointer and the ship
 * position, not read from the game's own aim field — otherwise the assertion
 * would just be checking the implementation against itself.
 *
 * Usage: node tools/aim-check.mjs [baseUrl] [outDir]
 */
import { launchChromium } from './browser.mjs';
import { mkdir, writeFile } from 'node:fs/promises';
import fs from 'node:fs';
import path from 'node:path';

const BASE = process.argv[2] ?? 'http://localhost:4173/';
const OUT = process.argv[3] ?? 'artifacts/aimcheck-out';

/** Ship nose angle (deg) the hull rotation should point at, given an offset. */
const expectedDeg = (dx, dy) => (Math.atan2(-dx, dy) * 180) / Math.PI;
/** Shortest signed difference between two angles, wrapped to (-180, 180]. */
const angDiff = (a, b) => {
  let d = (a - b) % 360;
  if (d <= -180) d += 360;
  else if (d > 180) d -= 360;
  return d;
};

const failures = [];
const rows = [];
const errors = [];

function check(name, ok, detail) {
  rows.push({ name, ok, detail });
  console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
  if (!ok) failures.push(`${name}: ${detail}`);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Polls until `read()` returns exactly `want`, or the deadline passes.
 *
 * The deadlines are generous on purpose: under the software renderer the
 * machine can be saturated for seconds, and a poll that gives up early turns
 * a slow machine into a red check. A poll that succeeds costs nothing extra —
 * it returns on the first read that matches.
 */
async function waitUntil(read, want, timeoutMs = 10000) {
  const deadline = Date.now() + timeoutMs;
  let value = await read();
  while (Date.now() < deadline) {
    if (value === want) return value;
    await sleep(50);
    value = await read();
  }
  return value;
}

/**
 * Polls until `read()` returns something different from `other`, or the
 * deadline passes. Used to wait for the HUD to repaint after a click.
 */
async function waitUntilChanged(read, other, timeoutMs = 10000) {
  const deadline = Date.now() + timeoutMs;
  let value = await read();
  while (Date.now() < deadline) {
    if (value !== other) return value;
    await sleep(50);
    value = await read();
  }
  return value;
}

/**
 * A dead player fires nothing and ignores the pointer entirely, so every aim
 * assertion has to run against a live ship. Restart the run if the check
 * wandered into a death or a game over.
 */
async function ensureAlive(page, label) {
  for (let i = 0; i < 40; i++) {
    const a = await page.evaluate(() => window.voidHunter?.debug?.aim?.() ?? null);
    if (a && !a.dead && a.hp > 0 && a.phase !== 'GAME_OVER' && a.phase !== 'TITLE') return a;
    await page.keyboard.press('Enter');
    await sleep(700);
  }
  throw new Error(`could not get a live ship before ${label}`);
}

/** Sweep the cursor to a point over `ms`, the way a hand moves a mouse. */
async function sweep(page, fromX, fromY, toX, toY, ms = 600) {
  const steps = 15;
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    await page.mouse.move(fromX + (toX - fromX) * t, fromY + (toY - fromY) * t);
    await sleep(ms / steps);
  }
  return { x: toX, y: toY };
}

async function main() {
  await mkdir(OUT, { recursive: true });
  const browser = await launchChromium({
    headless: true,
    args: [
      '--use-gl=angle',
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
      '--disable-gpu-sandbox',
      '--no-sandbox',
      '--mute-audio',
    ],
  });
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });

  const url = new URL(BASE);
  url.searchParams.set('capture', '1');
  await page.goto(url.toString(), { waitUntil: 'load', timeout: 45000 });
  await page.waitForSelector('canvas', { timeout: 20000 });

  const box = await page.locator('canvas').boundingBox();
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;

  // ---- Crosshair on the title screen.
  //
  // The reticle shows in EVERY phase, and the title is where it is easiest to
  // get wrong: the aim point is phase-gated, the crosshair is not. Measure it
  // here, before the game starts, and assert it again during play.
  const titleMouseX = box.width * 0.55;
  const titleMouseY = box.height * 0.4;
  await page.mouse.move(box.x + titleMouseX, box.y + titleMouseY, { steps: 10 });
  await sleep(600);
  const titleCross = await page.evaluate(() => window.voidHunter?.debug?.crosshair?.() ?? null);

  // Unlock the audio with a click and wait for the recorded track to decode:
  // the menus must play the 24 s loop of the recording, not the synth
  // patterns.
  await page.mouse.click(box.x + titleMouseX, box.y + titleMouseY);
  let titleAudio = null;
  for (let i = 0; i < 40; i++) {
    titleAudio = await page.evaluate(() => window.voidHunter?.debug?.audio?.() ?? null);
    if (titleAudio?.track?.playing) break;
    await sleep(250);
  }

  await page.keyboard.press('Enter');
  // Let the briefing hand over to live play and the first wave arrive.
  await sleep(5000);

  // ---- 1. Camera framing -------------------------------------------------
  const cam = await page.evaluate(() => window.voidHunter?.debug?.aim?.() ?? null);
  if (!cam) throw new Error('debug.aim() is missing — cannot verify');
  // Visible height at the play plane, straight from the perspective formula.
  const visH = 2 * cam.camZ * Math.tan((cam.fov * Math.PI) / 360);
  // Read the live constant rather than hardcoding a literal — otherwise this
  // assertion silently breaks every time CAMERA_DISTANCE changes.
  const camDistSetting = (() => {
    try {
      const src = fs.readFileSync(path.join(process.cwd(), 'src/core/settings.ts'), 'utf8');
      const m = src.match(/CAMERA_DISTANCE\s*=\s*(\d+)/);
      return m ? Number(m[1]) : null;
    } catch {
      return null;
    }
  })();
  const camTarget = camDistSetting ?? 46;
  check(
    `camera at CAMERA_DISTANCE = ${camTarget}`,
    Math.abs(cam.camZ - camTarget) < 0.5,
    `camZ=${cam.camZ.toFixed(2)} fov=${cam.fov}`,
  );
  check(
    'whole 30-unit playfield is inside the frame',
    visH > 30,
    `visible height=${visH.toFixed(1)} units (was ~26 at the old dolly)`,
  );

  // ---- 2. Enemy facing ---------------------------------------------------
  // Sample repeatedly: waves arrive over time, so one snapshot can be empty.
  let worst = null;
  for (let i = 0; i < 10; i++) {
    await sleep(900);
    const e = await page.evaluate(() => window.voidHunter?.debug?.enemies?.() ?? null);
    if (e && e.count >= 3) {
      worst = e;
      break;
    }
    worst = e ?? worst;
  }
  if (!worst || !worst.count) {
    check('enemies spawn during the check', false, 'no live enemies after 9s');
  } else {
    check(
      'enemies face DOWN the screen',
      worst.meanNoseY < -0.5,
      `${worst.count} live, mean nose-Y=${worst.meanNoseY.toFixed(2)} (-1 = straight down), ` +
        `${(worst.fracDown * 100).toFixed(0)}% down · ${JSON.stringify(worst.byKind)}`,
    );
  }
  await page.screenshot({ path: path.join(OUT, '01-enemies-facing.png') });

  // ---- 3 + 4. Nose tracks the pointer during the aim sweep ---------------
  // Targets are spread around the playfield. Each one is reached by a SMOOTH
  // 600 ms sweep, which is how a hand actually moves a mouse: the ship trails
  // the cursor in a stable direction, so at the end of the sweep the angle to
  // the cursor is both meaningful and steady, and the aim has had ~9 time
  // constants to converge. Teleporting the cursor instead makes the ship swing
  // through the target and the direction rotate under the aim mid-sample.
  const targets = [
    ['up', 0.0, -0.44],
    ['up-right', 0.36, -0.36],
    ['right', 0.46, 0.0],
    ['down-right', 0.34, 0.38],
    ['down', 0.0, 0.44],
    ['left', -0.46, 0.0],
    ['up-left', -0.34, -0.38],
  ];

  const noseErrs = [];
  await ensureAlive(page, 'the aim sweep');
  // Park the cursor over the playfield BEFORE pressing: the button goes down
  // on whatever is under the cursor, and Playwright's default cursor position
  // is (0,0) — outside the canvas, so the press would land on the page and
  // never reach the game's pointerdown handler.
  let cur = { x: cx, y: cy };
  await page.mouse.move(cur.x, cur.y);
  await page.mouse.down();
  for (let i = 0; i < targets.length; i++) {
    const [name, fx, fy] = targets[i];
    const tx = cx + fx * box.width * 0.46;
    const ty = cy + fy * box.height * 0.46;
    cur = await sweep(page, cur.x, cur.y, tx, ty);
    // Let the ship close in on the now-static cursor. This matters for the
    // SHOT comparison specifically: the newest round can be up to one fire
    // cooldown (0.1 s) old, and reading its heading while the cursor is still
    // sweeping measures how fast the aim was turning, not whether the gun
    // points where the nose does. The nose comparison is unaffected — the ship
    // approaches along a straight line, so the direction to the cursor barely
    // rotates as it closes.
    await sleep(250);

    const a = await page.evaluate(() => window.voidHunter?.debug?.aim?.() ?? null);
    const dist = Math.hypot(a.pointer.x - a.x, a.pointer.y - a.y);
    const want = expectedDeg(a.pointer.x - a.x, a.pointer.y - a.y);
    const noseErr = Math.abs(angDiff(a.aimDeg, want));
    noseErrs.push(noseErr);

    console.log(
      `    ${name.padEnd(10)} aim=${a.aimDeg.toFixed(1)}° want=${want.toFixed(1)}° ` +
        `err=${noseErr.toFixed(1)}° shot=${a.shotDeg === null ? 'n/a' : a.shotDeg.toFixed(1) + '°'} ` +
        `(age ${a.shotAge === null ? '-' : a.shotAge.toFixed(2)}s) offset=${dist.toFixed(2)}u ` +
        `shots=${a.friendlyShots} hp=${a.hp}`,
    );
    await page.screenshot({ path: path.join(OUT, `02-aim-${i + 1}-${name}.png`) });
  }
  await page.mouse.up();

  const worstNose = Math.max(...noseErrs);
  check(
    'nose tracks the pointer',
    worstNose < 20,
    `worst error ${worstNose.toFixed(1)}° across ${targets.length} targets ` +
      `(tolerance 20° covers the frame-timing residual of the pointer projection)`,
  );

  // ---- 5. The ship actually tracks the cursor --------------------------
  // Regression guard for the pointer-projection aliasing bug: with a broken
  // projection the "cursor" lands hundreds of units away (~400 units before
  // the fix) and the ship sits pinned in a corner no matter where the mouse
  // goes, so the gap never drops below 300. A few units is a clean separator.
  //
  // Two harness details, both learned the hard way:
  //   - Polled against a wall-clock budget, not a fixed sleep. Under software
  //     rendering the fixed-timestep catch-up cap throttles the sim to roughly
  //     half of real time, so a fixed wait measures the rasteriser, not the
  //     tracking. The ship is verified to run at its full speed cap.
  //   - The target sits near the canvas centre. A fixed SCREEN point keeps
  //     moving in world space as the camera follows the ship, so a target near
  //     the edge feeds back: ship moves down, camera follows, cursor drops
  //     further, ship chases it into the corner clamp and stops converging.
  let track = null;
  let trackErr = Infinity;
  let waited = 0;
  let polls = 0;
  for (let attempt = 0; attempt < 3; attempt++) {
    await ensureAlive(page, 'the cursor-tracking check');
    const tgt = { x: cx + box.width * 0.12, y: cy - box.height * 0.18 };
    await sweep(page, cx, cy, tgt.x, tgt.y, 400);
    track = null;
    trackErr = Infinity;
    waited = 0;
    polls = 0;
    while (waited < 9000) {
      await sleep(300);
      waited += 300;
      polls++;
      track = await page.evaluate(() => window.voidHunter?.debug?.aim?.() ?? null);
      trackErr = Math.hypot(track.pointer.x - track.x, track.pointer.y - track.y);
      // A death parks the ship; that is a different failure, so bail and retry.
      if (track.dead) break;
      if (trackErr < 3.5) break;
    }
    if (track && !track.dead && trackErr < 3.5) break;
  }
  check(
    'ship settles on the cursor',
    !track.dead && trackErr < 3.5 && Math.abs(track.pointer.x) < 12 && Math.abs(track.pointer.y) < 17,
    `ship=(${track.x.toFixed(1)}, ${track.y.toFixed(1)}) cursor=(${track.pointer.x.toFixed(1)}, ` +
      `${track.pointer.y.toFixed(1)}) gap=${trackErr.toFixed(2)}u after ${(waited / 1000).toFixed(1)}s ` +
      `in ${polls} polls (dead=${track.dead} hp=${track.hp}) — was ~400u before the aliasing fix`,
  );
  await page.screenshot({ path: path.join(OUT, '04-ship-on-cursor.png') });

  // ---- 6. The laser beam is drawn along the aim ------------------------
  // Asserting the mesh rotation, not the aim value: a beam drawn straight up
  // while the nose points at the cursor is exactly the bug, and it is
  // invisible in a screenshot of a 0.55-unit-wide additive quad.
  await ensureAlive(page, 'the laser check');
  await sweep(page, cx, cy, cx + box.width * 0.34, cy - box.height * 0.32, 500);
  await page.mouse.down({ button: 'right' });
  await sleep(600);
  const las = await page.evaluate(() => window.voidHunter?.debug?.aim?.() ?? null);
  await page.screenshot({ path: path.join(OUT, '03-laser-angled.png') });
  await page.mouse.up({ button: 'right' });
  const beamErr = Math.abs(angDiff(las.laserDeg, las.aimDeg));
  check(
    'laser beam is drawn along the aim',
    las.laserActive && beamErr < 1,
    `beam=${las.laserDeg.toFixed(1)}° aim=${las.aimDeg.toFixed(1)}° (Δ${beamErr.toFixed(2)}°) ` +
      `active=${las.laserActive}`,
  );

  // ---- Shots keep their heading, and match the aim when the cursor is still.
  //
  // The old "shots leave along the nose" check compared a fired shot's heading
  // against the CURRENT aim. That is wrong for the new behaviour: a shot is
  // frozen at the direction it was fired in, so a moving cursor makes the two
  // disagree by design. Two checks replace it:
  //   1. the heading must never change while the shot is in flight;
  //   2. with a still cursor it must equal the aim it was fired along.
  //
  // Both need a STILL ship. The ship is a critically-damped spring toward the
  // cursor, so it converges; once it is inside the aim deadzone the heading
  // stops rotating and both comparisons become exact instead of racy. So the
  // first thing this block does is wait for the ship to come to rest.
  await ensureAlive(page, 'the shot-heading checks');
  await page.mouse.move(cx, cy, { steps: 12 });
  // Wait for the ship to be AT REST, not just for the angle to stop moving.
  //
  // The angle alone is a bad proxy: inside the aim deadzone the angle freezes
  // while the ship is still gliding, and the moment the ship leaves the
  // deadzone the aim jumps. So require the physical preconditions as well —
  // no hitstop, no slow-mo, the ship barely moving — and then two consecutive
  // samples with the same angle.
  //
  // `hitstop <= 0`, not `=== 0`: the World counts the hitstop DOWN past zero
  // (`this.hitstop -= dtRaw` while it is positive) and never restores it, so
  // the raw counter is a small negative number after the first freeze. What
  // matters is that no freeze is ACTIVE, and the World only freezes while
  // `hitstop > 0`.
  let settled = false;
  let stable = 0;
  let prev = null;
  for (let i = 0; i < 120; i++) {
    const a = await page.evaluate(() => window.voidHunter?.debug?.aim?.() ?? null);
    await sleep(120);
    const quiet =
      !!a &&
      a.hitstop <= 0 &&
      a.slowmoFactor === 1 &&
      Math.abs(a.speed ?? 0) < 0.35;
    if (process.env.VH_DEBUG_SETTLE) {
      console.log(
        `SETTLE #${i} speed=${a ? a.speed.toFixed(3) : 'n/a'} aimDeg=${a ? a.aimDeg.toFixed(2) : 'n/a'} ` +
          `hitstop=${a?.hitstop} slowmoFactor=${a?.slowmoFactor} phase=${a?.phase} hp=${a?.hp} quiet=${quiet}`,
      );
    }
    if (quiet && prev && Math.abs(angDiff(a.aimDeg, prev.aimDeg)) < 0.05) {
      stable += 1;
      if (stable >= 2) {
        settled = true;
        break;
      }
    } else {
      stable = 0;
    }
    prev = a;
  }

  // Fire ONE shot and release the mouse BEFORE moving the cursor: the sim
  // polls the fire flag once per frame, so the press has to last long enough
  // to be seen, and no shot may be fired after the aim changes.
  // The check needs a NEW shot: an old bullet still in flight would also
  // report a zero drift. `shotsFired` counts the shots the player has taken
  // and `shotAge` is the age of the newest one.
  const before = await page.evaluate(() => window.voidHunter?.debug?.aim?.() ?? null);
  await page.mouse.down();
  await sleep(120);
  await page.mouse.up();
  // The shot has to have been processed by the game: under a saturated
  // renderer a fixed press can land between frames and the bullet does not
  // exist yet. Poll for it instead of assuming a duration is enough — and
  // wait for the NEW bullet (shotsFired), not for any bullet still in flight.
  await waitUntilChanged(
    async () => {
      const a = await page.evaluate(() => window.voidHunter?.debug?.aim?.() ?? null);
      return !!a && !!before && a.shotsFired > before.shotsFired && a.shotDeg !== null;
    },
    false,
    2000,
  );
  await sleep(30);
  const shotA = await page.evaluate(() => window.voidHunter?.debug?.aim?.() ?? null);

  // Now jump the cursor sideways, in one step. The aim snaps (no smoothing),
  // so the very next frame points somewhere else entirely.
  await page.mouse.move(cx + box.width * 0.3, cy, { steps: 1 });
  await sleep(140);
  const shotB = await page.evaluate(() => window.voidHunter?.debug?.aim?.() ?? null);

  // A shot's heading is a VECTOR angle (atan2 of the velocity); the aim angle
  // is a MESH rotation. They differ by 90 degrees, so the comparison has to
  // go through atan2(aimY, aimX) — comparing the two raw angles would always
  // report ~90 degrees of error.
  const aimVecDeg = (a) => (Math.atan2(a.aimY, a.aimX) * 180) / Math.PI;
  const drift =
    shotA && shotB && shotA.shotDeg !== null && shotB.shotDeg !== null
      ? Math.abs(angDiff(shotA.shotDeg, shotB.shotDeg))
      : Infinity;
  // The aim has to have actually moved, or the check proves nothing.
  const aimMoved = shotA && shotB ? Math.abs(angDiff(shotA.aimDeg, shotB.aimDeg)) : 0;
  const freshShot =
    !!before &&
    !!shotA &&
    shotA.shotsFired > before.shotsFired &&
    shotA.shotAge !== null &&
    shotA.shotAge < 0.3;
  check(
    'shot heading never changes',
    settled && freshShot && drift < 0.5 && aimMoved > 20,
    `drift ${drift === Infinity ? 'n/a' : drift.toFixed(3) + '°'} while the aim moved ` +
      `${aimMoved.toFixed(1)}° (shot ${shotA?.shotDeg === null || shotA?.shotDeg === undefined ? 'n/a' : shotA.shotDeg.toFixed(1) + '°'}` +
      `${shotB && shotB.shotDeg !== null ? ' → ' + shotB.shotDeg.toFixed(1) + '°' : ''}, settled=${settled}, fresh=${freshShot})`,
  );

  // The reference aim is the one sampled RIGHT BEFORE the press: that is the
  // vector the bullet left along. The brief's guard was `before.shotDeg !==
  // null`, but no friendly bullet is in flight at that instant — the last
  // shots of the sweep expired 1.6 s earlier — so that guard would make the
  // check unsatisfiable. What the comparison actually needs is the aim
  // components of that same reading.
  const restErr =
    shotA &&
    before &&
    shotA.shotDeg !== null &&
    Number.isFinite(before.aimX) &&
    Number.isFinite(before.aimY)
      ? Math.abs(angDiff(shotA.shotDeg, aimVecDeg(before)))
      : Infinity;
  // How far the aim moved between the press and the probe: a diagnostic, not
  // the number that decides. If it ever grows, the failure is "the aim moved
  // between the shot and the probe", not a bare angle.
  const aimDrift = shotA && before ? Math.abs(angDiff(shotA.aimDeg, before.aimDeg)) : Infinity;
  check(
    'shot heading matches aim at rest',
    settled && freshShot && restErr < 1,
    `error ${restErr === Infinity ? 'n/a' : restErr.toFixed(3) + '°'} with a still cursor` +
      ` (fresh=${freshShot}, age=${shotA?.shotAge === null || shotA?.shotAge === undefined ? 'n/a' : shotA.shotAge.toFixed(3) + 's'},` +
      ` aim drift between the shot and the probe ${aimDrift === Infinity ? 'n/a' : aimDrift.toFixed(3) + '°'})`,
  );

  // ---- The crosshair sits on the mouse, in canvas pixels.
  // The tolerance is 3 px, not 1: the reticle lives 0.4 units in front of the
  // play plane, and that offset costs about a pixel of perspective.
  const mouseX = box.width * 0.62;
  const mouseY = box.height * 0.34;
  await page.mouse.move(box.x + mouseX, box.y + mouseY, { steps: 12 });
  await sleep(500);
  const ch = await page.evaluate(() => window.voidHunter?.debug?.crosshair?.() ?? null);
  const chErr = ch ? Math.hypot(ch.x - mouseX, ch.y - mouseY) : Infinity;
  const titleErr = titleCross
    ? Math.hypot(titleCross.x - titleMouseX, titleCross.y - titleMouseY)
    : Infinity;
  check(
    'crosshair tracks the mouse',
    !!ch &&
      ch.visible &&
      chErr < 3 &&
      ch.painted > 200 &&
      !!titleCross &&
      titleCross.visible &&
      titleErr < 3,
    `play: ${ch ? `${chErr.toFixed(2)} px, visible=${ch.visible}, painted=${ch.painted}px` : 'no probe'}; ` +
      `title: ${titleCross ? `${titleErr.toFixed(2)} px, visible=${titleCross.visible}` : 'no probe'}`,
  );

  // ---- The mix, AND the recorded track that is supposed to be playing.
  const mix = await page.evaluate(() => window.voidHunter?.debug?.audio?.() ?? null);
  const effective = mix ? mix.sfxBusGain * mix.laserGainScale : NaN;
  const titleTrack = titleAudio?.track;
  const playTrack = mix?.track;
  check(
    'audio mix and the OST track',
    !!mix &&
      mix.ctx === 'running' &&
      // The REAL state of the context: `mix.ctx` only says "a context exists",
      // and a suspended one (what a rejected `resume()` leaves behind) would
      // report 'running' all the same.
      mix.ctxState === 'running' &&
      Math.abs(mix.sfxBusGain - 0.85) < 1e-6 &&
      Math.abs(effective - 0.65) < 1e-6 &&
      !!titleTrack &&
      titleTrack.playing &&
      !titleTrack.broken &&
      titleTrack.source === 'loop' &&
      !!playTrack &&
      playTrack.playing &&
      !playTrack.broken &&
      playTrack.source === 'full',
    `sfx=${mix?.sfxBusGain} laser=${mix?.laserGainScale} effective=${effective.toFixed(4)}; ` +
      `ctx=${mix?.ctx}/${mix?.ctxState}; ` +
      `title: ${titleTrack ? `${titleTrack.source} playing=${titleTrack.playing}` : 'n/a'}; ` +
      `play: ${playTrack ? `${playTrack.source} playing=${playTrack.playing}` : 'n/a'}`,
  );

  // ---- The pause screen's volume controls.
  //
  // All SIX buttons have to work: each one is clicked and the value is checked
  // in the three places it shows up (the DOM readout, the debug probe and the
  // persisted mix). A check that clicked one button would stay green with five
  // of them broken.
  //
  // A missing or renamed button must not abort the whole harness: the
  // exception would skip the other checks and report.json would never be
  // written. So the button count is probed up front and every click is
  // wrapped.
  const volButtons = await page.evaluate(
    () => document.querySelectorAll('.vh-hud__vol-btn').length,
  );
  const readVol = () =>
    page.evaluate(() => {
      const one = (k) =>
        document.querySelector(`.vh-hud__vol[data-vol="${k}"] .vh-hud__vol-val`)?.textContent ?? null;
      return { music: one('music'), sfx: one('sfx'), master: one('master') };
    });
  const readMix = () => page.evaluate(() => window.voidHunter?.debug?.audio?.() ?? null);
  const readStored = () =>
    page.evaluate(() => {
      try {
        return JSON.parse(localStorage.getItem('vh3d.volumes') ?? 'null');
      } catch {
        return null;
      }
    });
  const clickVol = async (key, dir) => {
    const before = (await readVol())[key];
    await page.click(`.vh-hud__vol[data-vol="${key}"] .vh-hud__vol-btn[data-dir="${dir}"]`);
    // Wait for the readout to repaint instead of sleeping a fixed amount: the
    // repainted number IS the proof that the click reached the game.
    return waitUntilChanged(async () => (await readVol())[key], before);
  };

  const readCursorHidden = () =>
    page.evaluate(() => document.body.classList.contains('vh-cursor-hidden'));

  // Pause, and wait for the game to actually be paused.
  await page.keyboard.press('p');
  const phasePaused = await waitUntil(
    () => page.evaluate(() => window.voidHunter?.debug?.aim?.()?.phase ?? null),
    'PAUSED',
  );
  // The OS cursor has to be BACK in the pause screen: the volume buttons are
  // right there and an invisible cursor is an unhittable button.
  //
  // The class is toggled on the next RENDERED frame, not on the key press,
  // so it has to be polled: reading it right after the phase flipped would
  // report the state of the frame before the pause.
  const cursorHiddenPaused = await waitUntilChanged(readCursorHidden, true);
  const vol0 = await readVol();
  const mix0 = await readMix();

  // Every row goes up one step and comes back down one step — and the value
  // after the "+" is asserted too: a round trip that never moved would leave
  // the same value and look green.
  //
  // The effects and master rows start the round one step ABOVE their default
  // and are not lowered back: the applied-gain check below compares the buses
  // against player-set values, not against the defaults — comparing against
  // the defaults would pass even if the slider never reached the GainNode.
  // Starting the round from a non-default level also proves the "+"/"-" pair
  // works from an arbitrary level, not just from the default.
  const up = {};
  let vol1 = null;
  let mix1 = null;
  let stored1 = null;
  let vol2 = null;
  let clickError = null;
  try {
    await clickVol('sfx', '1');
    await clickVol('master', '1');
    for (const key of ['music', 'sfx', 'master']) {
      await clickVol(key, '1');
      up[key] = (await readVol())[key];
      await clickVol(key, '-1');
    }
    vol1 = await readVol();
    mix1 = await readMix();
    stored1 = await readStored();
    // Leave the music one step up so the reload below proves the mix is
    // persisted and not just the default.
    await clickVol('music', '1');
    vol2 = await readVol();
  } catch (err) {
    clickError = String(err).slice(0, 160);
  }

  // Resume, and prove it: the game has to be running, not frozen under the
  // overlay (the playfield check reads canvas pixels, which the DOM overlay
  // does not cover, so a broken resume would stay green).
  await page.keyboard.press('p');
  const phaseResumed = await waitUntil(
    () => page.evaluate(() => window.voidHunter?.debug?.aim?.()?.phase ?? null),
    'PLAYING',
  );
  // ... and hidden again while flying, where the spatial crosshair takes over.
  const cursorHiddenPlaying = await waitUntilChanged(readCursorHidden, false);
  // The buses ramp towards their levels (effects 50 ms, master 30 ms) on the
  // AUDIO clock, and the harness reads the mix a few tens of ms after the
  // last click: that is not enough margin when the audio thread is starved by
  // the software renderer, and the read lands in the middle of the ramp.
  // Wait for it to land instead of measuring the ramp.
  //
  // The deadline has to be generous: the audio thread runs on the audio
  // clock, and when the renderer has every core the clock can stay put for
  // several seconds. The value that comes out of the poll is the one the
  // check below asserts — the poll does not relax anything.
  await waitUntilChanged(
    async () => {
      const m = await readMix();
      return (
        !!m &&
        Math.abs(m.sfxBusGain - m.sfxVolume) < 0.002 &&
        Math.abs(m.masterGain - m.masterVolume) < 0.002
      );
    },
    false,
    15000,
  );
  const mix2 = await readMix();

  const near = (a, b) => Math.abs(a - b) < 1e-6;
  check(
    'the pause screen has three volume controls',
    phasePaused === 'PAUSED' &&
      phaseResumed === 'PLAYING' &&
      !cursorHiddenPaused &&
      cursorHiddenPlaying &&
      vol0.music === '90%' &&
      vol0.sfx === '85%' &&
      vol0.master === '80%' &&
      !!vol1 &&
      vol1.music === '90%' &&
      vol1.sfx === '90%' &&
      vol1.master === '85%' &&
      up.music === '95%' &&
      up.sfx === '95%' &&
      up.master === '90%' &&
      !!vol2 &&
      vol2.music === '95%' &&
      mix0 &&
      near(mix0.musicVolume, 0.9) &&
      near(mix0.sfxVolume, 0.85) &&
      near(mix0.masterVolume, 0.8) &&
      mix1 &&
      near(mix1.musicVolume, 0.9) &&
      near(mix1.sfxVolume, 0.9) &&
      near(mix1.masterVolume, 0.85) &&
      mix2 &&
      near(mix2.musicVolume, 0.95) &&
      near(mix2.sfxBusGain, 0.9) &&
      near(mix2.masterGain, 0.85) &&
      stored1 &&
      near(stored1.music, 0.9) &&
      near(stored1.sfx, 0.9) &&
      near(stored1.master, 0.85) &&
      volButtons === 6 &&
      !clickError,
    `paused=${phasePaused} resumed=${phaseResumed} cursor[paused]=${cursorHiddenPaused} cursor[play]=${cursorHiddenPlaying}; ` +
      `vol0 ${vol0.music}/${vol0.sfx}/${vol0.master}; ` +
      `up ${up.music}/${up.sfx}/${up.master} → ` +
      `after ${vol1 ? `${vol1.music}/${vol1.sfx}/${vol1.master}` : 'n/a'} → ` +
      `${vol2 ? vol2.music : 'n/a'}; ` +
      `mix0 ${mix0 ? `${mix0.musicVolume}/${mix0.sfxVolume}/${mix0.masterVolume}` : 'n/a'}; ` +
      `mix1 ${mix1 ? `${mix1.musicVolume}/${mix1.sfxVolume}/${mix1.masterVolume}` : 'n/a'}; ` +
      `mix2 ${mix2 ? `${mix2.musicVolume}/${mix2.sfxBusGain}/${mix2.masterGain}` : 'n/a'}; ` +
      `stored=${JSON.stringify(stored1)}; ` +
      `buttons=${volButtons}${clickError ? ` error=${clickError}` : ''}`,
  );

  // ---- The applied bus gains, with the game running.
  //
  // The levels are what the player set; the gains are what actually reaches
  // the speakers. With the game running the music bus fades back up to the
  // music level (the pause leaves it at 0) and the master sits at its level.
  //
  // The levels here are NOT the defaults: the block above left music at 95%,
  // effects at 90% and master at 85% on purpose, so the buses are compared
  // against the levels the player set instead of against a constant.
  await waitUntilChanged(
    async () => {
      const m = await readMix();
      return (
        !!m &&
        Math.abs(m.bgmBusGain - m.musicVolume) < 0.002 &&
        Math.abs(m.sfxBusGain - m.sfxVolume) < 0.002 &&
        Math.abs(m.masterGain - m.masterVolume) < 0.002
      );
    },
    false,
    3000,
  );
  const gainMix = await readMix();
  check(
    'the audio buses run at the levels the player set',
    !!gainMix &&
      Math.abs(gainMix.bgmBusGain - 0.95) < 0.01 &&
      Math.abs(gainMix.sfxBusGain - 0.9) < 0.01 &&
      Math.abs(gainMix.masterGain - 0.85) < 0.01,
    gainMix
      ? `bgm=${gainMix.bgmBusGain.toFixed(4)} (level ${gainMix.musicVolume}) ` +
        `sfx=${gainMix.sfxBusGain.toFixed(4)} master=${gainMix.masterGain.toFixed(4)}`
      : 'no audio probe',
  );

  const diag = await page.evaluate(() => {
    const c = document.querySelector('canvas');
    const off = document.createElement('canvas');
    off.width = 60;
    off.height = 90;
    const ctx = off.getContext('2d');
    ctx.drawImage(c, 0, 0, 60, 90);
    const d = ctx.getImageData(0, 0, 60, 90).data;
    let lit = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] > 26) lit++;
    return { litRatio: +(lit / 5400).toFixed(3), info: window.voidHunter?.debugInfo ?? '' };
  });
  check('playfield is not black', diag.litRatio > 0.05, JSON.stringify(diag));
  check('no page errors', errors.length === 0, errors.slice(0, 5).join(' | '));

  // ---- The mix survives a reload.
  //
  // The music volume was left at 95%, which is not the default: if it comes
  // back at 95% after a reload, it came from the persisted mix. The marker
  // proves the page really reloaded — otherwise this would just read the
  // in-memory value and pass without testing anything.
  await page.evaluate(() => {
    window.__vhReloadMarker = 1;
  });
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('canvas', { timeout: 20000 });
  await waitUntilChanged(
    async () => {
      const a = await readMix();
      return !!a && Math.abs(a.musicVolume - 0.95) < 1e-6;
    },
    false,
  );
  const afterReload = await readMix();
  const markerGone = await page.evaluate(() => window.__vhReloadMarker === undefined);
  check(
    'the volume mix survives a reload',
    !!afterReload &&
      Math.abs(afterReload.musicVolume - 0.95) < 1e-6 &&
      Math.abs(afterReload.sfxVolume - 0.9) < 1e-6 &&
      Math.abs(afterReload.masterVolume - 0.85) < 1e-6 &&
      markerGone,
    afterReload
      ? `music=${afterReload.musicVolume} sfx=${afterReload.sfxVolume} master=${afterReload.masterVolume} ` +
        `reloaded=${markerGone}`
      : 'no audio probe',
  );

  // The reload above is the most likely place for a new exception (it parses
  // the persisted mix and re-registers every listener), and the 'no page
  // errors' row ran before it.
  check('no page errors after the reload', errors.length === 0, errors.slice(0, 5).join(' | '));

  // ---- A corrupt persisted mix must fall back to the defaults.
  //
  // The persisted mix is the one thing the game parses on boot, so a broken
  // payload has to degrade to the defaults instead of taking the whole game
  // down with it.
  await page.evaluate(() => localStorage.setItem('vh3d.volumes', '{"music":"nope","sfx":'));
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('canvas', { timeout: 20000 });
  await waitUntilChanged(
    async () => {
      const a = await readMix();
      return !!a && Math.abs(a.musicVolume - 0.9) < 1e-6;
    },
    false,
  );
  const corruptMix = await readMix();
  check(
    'a corrupt persisted mix falls back to the defaults',
    !!corruptMix &&
      Math.abs(corruptMix.musicVolume - 0.9) < 1e-6 &&
      Math.abs(corruptMix.sfxVolume - 0.85) < 1e-6 &&
      Math.abs(corruptMix.masterVolume - 0.8) < 1e-6,
    corruptMix
      ? `music=${corruptMix.musicVolume} sfx=${corruptMix.sfxVolume} master=${corruptMix.masterVolume}`
      : 'no audio probe',
  );

  // ---- Losing focus or leaving the window ends pointer control.
  //
  // The reload above dropped the game back to the title screen, and the OS
  // cursor is only hidden while the pointer is active AND the world is
  // playing: start a run again and put the pointer over the canvas first.
  await page.keyboard.press('Enter');
  await waitUntil(
    () => page.evaluate(() => window.voidHunter?.debug?.aim?.()?.phase ?? null),
    'PLAYING',
    15000,
  );
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5, { steps: 4 });
  await sleep(400);
  const cursorHeld = await page.evaluate(() => document.body.classList.contains('vh-cursor-hidden'));
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  // The class is toggled on the next RENDERED frame, so poll it instead of
  // sleeping a fixed amount: under the software renderer a frame can take
  // longer than the sleep the brief allowed.
  const cursorAfterBlur = await waitUntilChanged(
    () => page.evaluate(() => document.body.classList.contains('vh-cursor-hidden')),
    true,
  );
  await page.evaluate(() => document.dispatchEvent(new PointerEvent('pointerleave')));
  await sleep(200);
  const cursorAfterLeave = await page.evaluate(() => document.body.classList.contains('vh-cursor-hidden'));
  check(
    'losing focus or leaving the window ends pointer control',
    cursorHeld === true && cursorAfterBlur === false && cursorAfterLeave === false,
    `held=${cursorHeld} afterBlur=${cursorAfterBlur} afterLeave=${cursorAfterLeave}`,
  );
  // The blur turned the pointer control off: move the mouse back over the
  // canvas so the checks that follow (the clamp, the aim snap) see a live
  // pointer again.
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5, { steps: 4 });
  await sleep(300);

  // ---- The pointer outside the canvas clamps to its edge.
  await page.mouse.move(box.x - 40, box.y + box.height / 2);
  await sleep(300);
  const clamped = await page.evaluate(() => window.voidHunter?.debug?.crosshair?.() ?? null);
  check(
    'the pointer clamps to the canvas edge',
    !!clamped &&
      clamped.x >= -2 &&
      clamped.x <= box.width + 2 &&
      clamped.y >= -2 &&
      clamped.y <= box.height + 2,
    clamped
      ? `x=${clamped.x.toFixed(1)} y=${clamped.y.toFixed(1)} (canvas ${box.width}x${box.height})`
      : 'no crosshair probe',
  );

  // ---- The aim snaps: the first value it takes is already the final one.
  // With the old smoothing the aim would pass through intermediate angles, and
  // the first value it took would differ from the settled one.
  //
  // The comparison cannot be "first value vs settled value": the aim's target
  // travels with the camera — the pointer's world position moves a little
  // every frame even while the cursor is still — so with a snap the aim takes
  // different values frame to frame anyway and that comparison fails just the
  // same. What discriminates the smoothing is the RESIDUAL against the target
  // on the first frame the aim moves.
  const readAim = async () => page.evaluate(() => window.voidHunter?.debug?.aim?.() ?? null);
  const aimBefore = await readAim();
  await page.mouse.move(box.x + box.width * 0.22, box.y + box.height * 0.24, { steps: 1 });
  // The aim has to land on the pointer's direction on the FIRST frame it
  // moves. With the old smoothing it would still be most of the way off.
  const after = await waitUntilChanged(
    async () => {
      const a = await readAim();
      return a && Math.abs(a.aimDeg - aimBefore.aimDeg) > 0.05 ? a : null;
    },
    null,
    2000,
  );
  // Both angles are VECTOR angles: atan2(y, x). The aim's own vector is
  // (aimY, aimX); the target's is from the ship to the pointer.
  const want = after ? Math.atan2(after.pointer.y - after.y, after.pointer.x - after.x) : null;
  const got = after ? Math.atan2(after.aimY, after.aimX) : null;
  const residual = want !== null && got !== null ? Math.abs(angDiff(got, want)) : Infinity;
  check(
    'the aim snaps instead of easing',
    residual < 5,
    `residual ${residual === Infinity ? 'n/a' : residual.toFixed(2) + '°'}`,
  );

  await browser.close();
  await writeFile(
    path.join(OUT, 'report.json'),
    JSON.stringify({ base: BASE, cam, enemies: worst, rows, errors, diag }, null, 2),
  );

  console.log('\n=== SUMMARY ===');
  console.log(`${rows.length - failures.length}/${rows.length} checks passed`);
  if (failures.length) {
    failures.forEach((f) => console.log('  ! ' + f));
    process.exitCode = 1;
  }
  console.log(`shots: ${path.join(OUT)}`);
}

main().catch((e) => {
  console.error('AIM CHECK FAILED:', e.message);
  process.exitCode = 1;
});
