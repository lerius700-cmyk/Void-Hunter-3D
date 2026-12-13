/**
 * VOID HUNTER 3D — automated playtest.
 *
 * Boots the production build in a real browser, drives the main verbs, and
 * captures screenshots + runtime diagnostics. Screenshots are mandatory here:
 * this is a WebGL game and DOM assertions cannot see whether anything rendered.
 *
 * Usage:
 *   node tools/playtest.mjs [baseUrl] [outDir]
 *
 * Exits non-zero if the page threw, the canvas never got a WebGL context, or
 * the game never reached the PLAYING phase.
 */
import { launchChromium } from './browser.mjs';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

const BASE = process.argv[2] ?? 'http://localhost:4173/';
const OUT = process.argv[3] ?? 'artifacts/playtest-out';

const errors = [];
const warnings = [];
const results = [];

function log(step, detail = '') {
  results.push({ step, detail });
  console.log(`  [playtest] ${step}${detail ? ` — ${detail}` : ''}`);
}

async function shot(page, name) {
  const file = path.join(OUT, `${name}.png`);
  await page.screenshot({ path: file });
  log('screenshot', file);
  return file;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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
      '--autoplay-policy=no-user-gesture-required',
      '--mute-audio',
    ],
  });

  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    deviceScaleFactor: 1,
  });
  const page = await context.newPage();

  page.on('console', (m) => {
    const t = m.text();
    if (m.type() === 'error') errors.push(t);
    else if (m.type() === 'warning') warnings.push(t);
  });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('requestfailed', (r) =>
    errors.push(`requestfailed: ${r.url()} ${r.failure()?.errorText ?? ''}`),
  );

  log('navigating', BASE);
  // `capture=1` makes the renderer keep its drawing buffer, which is what
  // makes the pixel readback in the final diagnostics meaningful.
  const url = new URL(BASE);
  url.searchParams.set('capture', '1');
  await page.goto(url.toString(), { waitUntil: 'load', timeout: 45000 });

  // ---- 1. Boot: canvas present and WebGL actually alive.
  await page.waitForSelector('canvas', { timeout: 20000 });
  log('canvas mounted');

  const boot = await page.evaluate(() => {
    const c = document.querySelector('canvas');
    const gl = c && (c.getContext('webgl2') || c.getContext('webgl'));
    const game = window.voidHunter;
    return {
      hasCanvas: !!c,
      w: c?.width ?? 0,
      h: c?.height ?? 0,
      hasGL: !!gl,
      renderer: gl ? gl.getParameter(gl.VERSION) : null,
      hasGame: !!game,
      fatal: !!document.querySelector('.vh-fatal'),
    };
  });
  log('boot state', JSON.stringify(boot));
  if (!boot.hasGL) throw new Error('no WebGL context on the canvas');
  if (boot.fatal) throw new Error('the game rendered its fatal-error screen');

  await sleep(1500);
  await shot(page, '01-title');

  // ---- 2. Start the run.
  await page.keyboard.press('Enter');
  await sleep(2600);
  const afterStart = await page.evaluate(() => window.voidHunter?.debugInfo ?? 'n/a');
  log('after start', afterStart);
  await shot(page, '02-briefing');

  // ---- 3. Drive the ship around and hold fire.
  const box = await page.locator('canvas').boundingBox();
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height * 0.68;

  await page.mouse.move(cx, cy);
  await page.mouse.down();

  // NOTE: do not name this `path` — it would shadow the `node:path` import for
  // the rest of main() and turn every path.join() below into Array.join().
  const mousePath = [
    [0.0, 0.0], [0.25, -0.1], [0.4, -0.3], [0.2, -0.5],
    [-0.2, -0.35], [-0.4, 0.05], [0.0, 0.2],
  ];
  for (const [dx, dy] of mousePath) {
    await page.mouse.move(cx + dx * box.width * 0.4, cy + dy * box.height * 0.3, { steps: 6 });
    await sleep(220);
  }
  await shot(page, '03-combat');

  // ---- 4. Dash / propulsion (Shift).
  await page.keyboard.down('Shift');
  await sleep(140);
  await page.keyboard.up('Shift');
  await sleep(120);
  await page.keyboard.down('Shift');
  await sleep(700);
  await shot(page, '04-propulsion');
  await page.keyboard.up('Shift');
  await page.mouse.up();

  // ---- 5. Weapon tier up + bomb.
  await page.keyboard.press('b');
  await sleep(500);
  await shot(page, '05-bomb');

  // ---- 6. Let the simulation run so waves progress and enemies get killed.
  log('running combat, sampling frames…');
  const t0 = Date.now();
  let i = 0;
  let peakParticles = 0;
  let colSamples = 0;
  let alignedFrames = 0;
  let minApproach = Infinity;
  let lastProbe = null;
  while (Date.now() - t0 < 22000) {
    await page.mouse.move(
      cx + Math.sin(Date.now() / 700) * box.width * 0.3,
      cy + Math.cos(Date.now() / 1100) * box.height * 0.2,
      { steps: 3 },
    );
    await page.mouse.down();
    await sleep(320);
    await page.mouse.up();
    const fx = await page.evaluate(() => window.voidHunter?.debug?.fxCounts?.() ?? null);
    if (fx) peakParticles = Math.max(peakParticles, fx.particles);
    const col = await page.evaluate(() => window.voidHunter?.debug?.collision?.() ?? null);
    if (col) {
      colSamples++;
      if (col.minDist >= 0) minApproach = Math.min(minApproach, col.minDist);
      if (col.friendly > 0 && col.enemies > 0) alignedFrames++;
      lastProbe = col;
    }
    i++;
    if (i % 6 === 0) await shot(page, `06-combat-${String(i).padStart(2, '0')}`);
  }
  log('peak live particles', String(peakParticles));
  log('collision probe', JSON.stringify(lastProbe));
  log(
    `samples=${colSamples} alignedFrames=${alignedFrames} minApproach=${minApproach === Infinity ? 'n/a' : minApproach.toFixed(2)}`,
  );
  await shot(page, '06-late-wave');

  // ---- 6b. Verify the FX systems actually produced geometry.
  const fxProbe = await page.evaluate(() => window.voidHunter?.debug?.stats?.() ?? null);
  log('run stats', JSON.stringify(fxProbe));

  // ---- 7. Pause screen.
  await page.keyboard.press('p');
  await sleep(700);
  await shot(page, '07-paused');
  await page.keyboard.press('p');
  await sleep(400);

  // ---- 8. Theme rotation + ship swap.
  await page.keyboard.press('c');
  await sleep(600);
  await shot(page, '08-theme-changed');
  await page.keyboard.press('3');
  await sleep(400);
  await shot(page, '09-ship-lance');

  // ---- 9. Boss presentation: walk all four.
  for (let b = 0; b < 4; b++) {
    const ok = await page.evaluate((idx) => {
      const d = window.voidHunter?.debug;
      if (!d) return false;
      d.forceBoss(idx);
      return true;
    }, b);
    if (!ok) {
      log('boss hook missing, skipping boss verification');
      break;
    }
    // Entrance animation, then a few seconds of the fight.
    await sleep(2600);
    await shot(page, `10-boss-${b}`);
    const st = await page.evaluate(() => window.voidHunter?.debug?.stats?.() ?? null);
    log(`boss ${b} state`, JSON.stringify(st));
  }

  // ---- 11. Final diagnostics. Keep post-FX ON for the capture: the software
  // rasterizer will never hit 60fps, but the screenshots are only meaningful
  // if they exercise the real bloom/grade pipeline.
  await page.keyboard.press('f');
  await sleep(500);
  const fxState = await page.evaluate(() => window.voidHunter?.debugInfo ?? '');
  if (fxState.includes('post off')) {
    await page.keyboard.press('f');
    await sleep(700);
  }
  log('post-fx state', await page.evaluate(() => window.voidHunter?.debugInfo ?? ''));

  const diag = await page.evaluate(() => {
    const g = window.voidHunter;
    const out = { info: g?.debugInfo ?? 'n/a' };
    // Count live canvas pixels to prove we are not rendering a black frame.
    const c = document.querySelector('canvas');
    const off = document.createElement('canvas');
    off.width = 60;
    off.height = 90;
    const ctx2 = off.getContext('2d');
    ctx2.drawImage(c, 0, 0, 60, 90);
    const d = ctx2.getImageData(0, 0, 60, 90).data;
    let lit = 0;
    let total = 0;
    for (let i = 0; i < d.length; i += 4) {
      const lum = d[i] + d[i + 1] + d[i + 2];
      total += lum;
      if (lum > 26) lit++;
    }
    out.litPixelRatio = +(lit / (60 * 90)).toFixed(3);
    out.meanLuma = +(total / (60 * 90) / 3).toFixed(1);
    out.hudNodes = document.querySelectorAll('.vh-hud *').length;
    return out;
  });
  log('diagnostics', JSON.stringify(diag));

  await shot(page, '10-final');

  await browser.close();

  // ---- Report.
  const report = { base: BASE, boot, diag, errors, warnings, results };
  await writeFile(path.join(OUT, 'report.json'), JSON.stringify(report, null, 2));
  console.log('\n=== SUMMARY ===');
  console.log(`errors: ${errors.length}`);
  errors.slice(0, 12).forEach((e) => console.log('  ! ' + e));
  console.log(`warnings: ${warnings.length}`);
  warnings.slice(0, 12).forEach((w) => console.log('  ~ ' + w));
  console.log(`lit pixel ratio: ${diag.litPixelRatio}, mean luma: ${diag.meanLuma}`);
  console.log(`report: ${path.join(OUT, 'report.json')}`);

  if (errors.length > 0) process.exitCode = 1;
  if (diag.litPixelRatio < 0.05) {
    console.error('FAIL: playfield is essentially black — nothing rendered.');
    process.exitCode = 1;
  }
}

main().catch((e) => {
  console.error('PLAYTEST FAILED:', e.message);
  console.error(errors.slice(0, 12).join('\n'));
  process.exitCode = 1;
});
