/**
 * Launch Chromium for the capture harnesses.
 *
 * Playwright pins one exact browser revision, and the local cache does not
 * always hold that revision — an `npm install` that bumps the playwright
 * package leaves the cache with a different one, and then every launch fails
 * with "Executable doesn't exist at ...chromium_headless_shell-1243...". That
 * breaks `npm run aimcheck` and `npm run playtest` for everyone, not just
 * here.
 *
 * Rather than make the harness depend on a specific download, fall back to any
 * Chromium already in the cache. The full browser is preferred over the
 * headless shell: it accepts every flag the harnesses pass, and it is the
 * build that works with `--use-angle=swiftshader`.
 */
import { chromium } from 'playwright';
import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';

const CACHE = path.join(process.env.LOCALAPPDATA ?? process.env.HOME ?? '', 'ms-playwright');

/** Any cached Chromium, newest first. Null when the cache is empty. */
export function findCachedChromium() {
  if (!existsSync(CACHE)) return null;
  const dirs = readdirSync(CACHE)
    .filter((d) => d.startsWith('chromium-'))
    .sort()
    .reverse();
  for (const d of dirs) {
    const exe = path.join(CACHE, d, 'chrome-win64', 'chrome.exe');
    if (existsSync(exe)) return exe;
  }
  return null;
}

/**
 * Launch with the pinned revision when it is present, and with a cached
 * Chromium when it is not.
 */
export async function launchChromium(opts = {}) {
  try {
    return await chromium.launch({ headless: true, ...opts });
  } catch (err) {
    const exe = findCachedChromium();
    if (!exe) throw err;
    return chromium.launch({ headless: true, executablePath: exe, ...opts });
  }
}
