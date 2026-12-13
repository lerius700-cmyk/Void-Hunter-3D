/**
 * Prune the verification artifacts.
 *
 * The capture directories are 99.9% PNG screenshots: 851 of them were 737 MB,
 * while the 70 `report.json` files — the numeric evidence of the gate — were
 * 0.24 MB. This keeps the report.json of EVERY run and the screenshots of the
 * last run of each type, and prunes the rest.
 *
 * Dry-run by default: pass --apply to actually delete. A run whose newest file
 * is younger than MIN_AGE_MIN is never touched, so pruning while a playtest is
 * running is safe.
 *
 * Usage: node tools/prune-artifacts.mjs [--apply]
 */
import { readdir, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ARTIFACTS = path.join(ROOT, 'artifacts');

/**
 * How many runs per type keep their screenshots. One: the LAST run of each
 * type is the current verifiable state, and the numeric history is in the
 * report.json files, which are never pruned.
 */
const KEEP_RUNS = 1;

/** A run younger than this is considered in progress and is never pruned. */
const MIN_AGE_MIN = 60;

/** A run without a report.json is evidence of a failure — but only while it
 *  is recent. The old manual-capture folders in here are from finished
 *  sessions: their ledgers already summarised them. */
const NO_REPORT_MAX_AGE_H = 24;

const apply = process.argv.includes('--apply');

const MB = 1048576;

async function filesOf(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = [];
  for (const e of entries) {
    if (!e.isFile()) continue;
    const p = path.join(dir, e.name);
    // A run can write a file between the readdir and the stat: skip the one
    // that vanished instead of crashing the prune half-way through.
    const s = await stat(p).catch(() => null);
    if (!s) continue;
    files.push({ name: e.name, path: p, size: s.size, mtime: s.mtimeMs });
  }
  return files;
}

async function main() {
  let entries;
  try {
    entries = await readdir(ARTIFACTS, { withFileTypes: true });
  } catch {
    console.log('artifacts/ no existe — nada que podar.');
    return;
  }

  const runs = [];
  for (const e of entries) {
    if (!e.isDirectory()) continue;
    const dir = path.join(ARTIFACTS, e.name);
    const files = await filesOf(dir);
    if (files.length === 0) continue;
    const pngs = files.filter((f) => f.name.toLowerCase().endsWith('.png'));
    const hasReport = files.some((f) => f.name.toLowerCase().endsWith('report.json'));
    const newest = Math.max(...files.map((f) => f.mtime));
    runs.push({ name: e.name, files, pngs, hasReport, newest });
  }
  runs.sort((a, b) => b.newest - a.newest);

  const now = Date.now();
  const minAge = MIN_AGE_MIN * 60_000;
  const kept = [];
  // The LAST run of each type keeps its screenshots: the aim-check runs and
  // the playtest runs are different evidence (numeric vs. visual) and either
  // one can be the most recent one.
  const keptByType = new Map();
  const skipped = [];
  let pruneFiles = 0;
  let pruneBytes = 0;

  for (const r of runs) {
    const young = now - r.newest < minAge;
    if (r.pngs.length === 0) {
      skipped.push(`${r.name} (sin PNG)`);
      continue;
    }
    // Only real runs take a slot (KEEP_RUNS per type). The manual capture
    // folders are not runs and must not steal the slot of the last
    // aim-check.
    const type = r.name.startsWith('playtest')
      ? 'playtest'
      : r.name.startsWith('aimcheck')
        ? 'aimcheck'
        : null;
    if (type) {
      const keptOfType = keptByType.get(type) ?? 0;
      if (keptOfType < KEEP_RUNS) {
        keptByType.set(type, keptOfType + 1);
        kept.push(r.name);
        if (young) skipped.push(`${r.name} (en curso, < ${MIN_AGE_MIN} min)`);
        continue;
      }
    }
    if (young) {
      skipped.push(`${r.name} (en curso, < ${MIN_AGE_MIN} min)`);
      continue;
    }
    if (!r.hasReport) {
      const ageH = (now - r.newest) / 3_600_000;
      if (ageH > NO_REPORT_MAX_AGE_H) {
        for (const f of r.pngs) {
          pruneFiles += 1;
          pruneBytes += f.size;
          if (apply) await rm(f.path, { force: true });
        }
      } else {
        skipped.push(`${r.name} (sin report.json, corrida fallida reciente — se conserva)`);
      }
      continue;
    }
    for (const f of r.pngs) {
      pruneFiles += 1;
      pruneBytes += f.size;
      if (apply) await rm(f.path, { force: true });
    }
  }

  console.log(
    `corridas: ${runs.length} · se conservan ${kept.length} con PNG · a podar: ${pruneFiles} PNG (${(pruneBytes / MB).toFixed(1)} MB)`,
  );
  for (const s of skipped) console.log(`  conserva ${s}`);
  console.log(
    apply
      ? `borrados ${(pruneBytes / MB).toFixed(1)} MB`
      : 'dry-run: no se borró nada (usá --apply)',
  );
}

await main();
