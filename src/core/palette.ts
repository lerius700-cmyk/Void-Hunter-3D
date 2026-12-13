/**
 * VOID HUNTER 3D — palette.
 *
 * Direct port of `src/utils/palette.py` (v1.2.5). The 64-char ASCII palette is
 * the visual DNA of the original pygame build; we keep it byte-for-byte so the
 * 3D edition reads as the same game, just lit properly.
 *
 * Categories (GDD §8):
 *   12 Negros / Grises / Blancos   — background, stars, highlights
 *   10 Rojos / Naranjas            — plasma, fire, danger, mars
 *   10 Azules / Cyans               — ion, void, tech, teal
 *   6  Verdes                      — UI, shields, health
 *   8  Violetas / Magentas          — shock, dusk, special
 *   6  Dorados / Amber             — act 3, score, rank
 *   2  Pink                        — pink void theme
 *                                  ─────
 *                                  64 colors
 */

export type RGB = readonly [number, number, number];

export const PALETTE = {
  // --- Universals: transparency / neutrals (12) ---
  ' ': [0, 0, 0] as RGB, // transparent / void bg
  '░': [40, 40, 60] as RGB, // shadow soft
  '▒': [80, 80, 100] as RGB, // mid-gray outline shadow
  '▓': [120, 120, 140] as RGB, // light gray debris
  '.': [160, 160, 180] as RGB, // distant stars / dithered
  ':': [200, 200, 220] as RGB, // nearby stars / scanline
  '-': [220, 220, 240] as RGB, // metallic highlight
  '=': [240, 240, 255] as RGB, // ship base light
  '+': [255, 255, 255] as RGB, // pure white / beams / flash
  '*': [255, 240, 200] as RGB, // warm white / charge L3
  '~': [180, 200, 255] as RGB, // cool white / ion glow
  '^': [100, 100, 120] as RGB, // outline dark
  // --- Rojos / Naranjas (10) ---
  r: [255, 60, 40] as RGB, // danger red / hit flash
  R: [200, 40, 20] as RGB, // deep red / kamikaze glow
  '1': [255, 100, 40] as RGB, // plasma L1
  '2': [255, 140, 60] as RGB, // plasma L2
  '3': [255, 180, 80] as RGB, // plasma L3 / fire
  '4': [255, 220, 100] as RGB, // bright fire / muzzle
  '5': [255, 240, 140] as RGB, // yellow fire / sun
  o: [180, 80, 40] as RGB, // mars accent
  O: [220, 100, 40] as RGB, // mars highlight
  p: [255, 80, 40] as RGB, // plasma special / kamikaze core
  // --- Azules / Cyans (10) ---
  b: [40, 80, 180] as RGB, // blue void base
  B: [80, 120, 220] as RGB, // blue void mid
  c: [80, 200, 255] as RGB, // cyan ion L1
  C: [120, 220, 255] as RGB, // cyan bright / ion L2
  i: [40, 160, 220] as RGB, // ion trail
  I: [100, 200, 240] as RGB, // ion highlight
  t: [80, 220, 200] as RGB, // teal nebula
  T: [140, 240, 220] as RGB, // teal highlight
  n: [40, 60, 120] as RGB, // deep void
  N: [80, 100, 180] as RGB, // mid void
  // --- Verdes (6) ---
  g: [80, 200, 80] as RGB, // health / shield
  G: [120, 240, 120] as RGB, // health highlight
  e: [40, 160, 80] as RGB, // dark green / UI
  E: [80, 200, 120] as RGB, // mid green
  l: [180, 255, 120] as RGB, // lime / power-up P
  L: [220, 255, 180] as RGB, // lime highlight
  // --- Violetas / Magentas (8) ---
  v: [180, 80, 220] as RGB, // shock base
  V: [220, 120, 255] as RGB, // shock highlight
  m: [220, 80, 180] as RGB, // magenta / dusk
  M: [255, 120, 200] as RGB, // magenta bright
  d: [120, 80, 180] as RGB, // purple dusk base
  D: [160, 100, 220] as RGB, // purple dusk mid
  k: [80, 40, 120] as RGB, // deep dusk
  K: [140, 80, 180] as RGB, // mid dusk
  // --- Dorados / Amber (6) ---
  y: [255, 200, 80] as RGB, // gold / score popup
  Y: [255, 220, 120] as RGB, // gold highlight
  a: [220, 160, 60] as RGB, // amber
  A: [255, 200, 100] as RGB, // amber bright
  q: [180, 130, 40] as RGB, // dark gold
  Q: [140, 100, 30] as RGB, // deep amber
  // --- Pink (2) ---
  h: [255, 100, 180] as RGB, // pink void base
  H: [255, 160, 220] as RGB, // pink void highlight
  // --- Accent extension (10) ---
  '0': [255, 60, 200] as RGB, // magenta-pink accent
  '6': [200, 255, 60] as RGB, // chartreuse
  '7': [60, 255, 200] as RGB, // mint
  '8': [100, 60, 255] as RGB, // deep blue-violet
  '9': [255, 100, 60] as RGB, // peach
  j: [60, 100, 255] as RGB, // electric blue
  J: [100, 160, 255] as RGB, // electric blue mid
  f: [180, 60, 100] as RGB, // raspberry
  x: [80, 200, 100] as RGB, // bright green
  X: [160, 100, 60] as RGB, // copper
} as const satisfies Record<string, RGB>;

export type PaletteChar = keyof typeof PALETTE;

export const PALETTE_CHARS = Object.keys(PALETTE) as PaletteChar[];

export type ThemeName =
  | 'blue_void'
  | 'pink_void'
  | 'mars'
  | 'teal'
  | 'purple_dusk'
  | 'gold_amber';

export interface Theme {
  name: ThemeName;
  bg: RGB;
  nebula: readonly RGB[];
  stars: readonly RGB[];
  accent: RGB;
  particleTint: RGB;
}

function mkTheme(
  name: ThemeName,
  bg: RGB,
  nebula: readonly RGB[],
  stars: readonly RGB[],
  accent: RGB,
  particleTint: RGB,
): Theme {
  return { name, bg, nebula, stars, accent, particleTint };
}

export const THEMES: Record<ThemeName, Theme> = {
  blue_void: mkTheme(
    'blue_void',
    [0, 0, 0],
    [
      [40, 60, 120],
      [80, 100, 180],
      [40, 80, 180],
    ],
    [
      [160, 160, 180],
      [200, 200, 220],
      [180, 200, 255],
    ],
    [80, 200, 255],
    [80, 200, 255],
  ),
  pink_void: mkTheme(
    'pink_void',
    [0, 0, 0],
    [
      [80, 40, 120],
      [120, 80, 180],
      [255, 100, 180],
    ],
    [
      [160, 160, 180],
      [200, 200, 220],
      [180, 200, 255],
    ],
    [255, 160, 220],
    [255, 100, 180],
  ),
  mars: mkTheme(
    'mars',
    [0, 0, 0],
    [
      [180, 80, 40],
      [220, 100, 40],
      [255, 60, 40],
    ],
    [
      [255, 220, 100],
      [255, 240, 140],
      [255, 240, 200],
    ],
    [255, 180, 80],
    [255, 140, 60],
  ),
  teal: mkTheme(
    'teal',
    [0, 0, 0],
    [
      [80, 220, 200],
      [140, 240, 220],
      [40, 80, 180],
    ],
    [
      [160, 160, 180],
      [255, 255, 255],
      [180, 200, 255],
    ],
    [140, 240, 220],
    [80, 220, 200],
  ),
  purple_dusk: mkTheme(
    'purple_dusk',
    [0, 0, 0],
    [
      [80, 40, 120],
      [140, 80, 180],
      [120, 80, 180],
    ],
    [
      [255, 255, 255],
      [255, 240, 200],
      [180, 200, 255],
    ],
    [220, 120, 255],
    [220, 120, 255],
  ),
  gold_amber: mkTheme(
    'gold_amber',
    [0, 0, 0],
    [
      [180, 130, 40],
      [140, 100, 30],
      [220, 160, 60],
    ],
    [
      [255, 220, 120],
      [255, 240, 200],
      [255, 255, 255],
    ],
    [255, 200, 80],
    [255, 200, 80],
  ),
};

export const THEME_NAMES = Object.keys(THEMES) as ThemeName[];

export function getTheme(name: string): Theme {
  return THEMES[name as ThemeName] ?? THEMES.blue_void;
}

/** Look up a palette entry by its ASCII char. Unknown chars fall back to magenta. */
export function c(ch: PaletteChar): RGB {
  return PALETTE[ch] ?? PALETTE['0'];
}

/** Convert 0..255 RGB into a linear-space hex integer for three.js Color. */
export function hex(rgb: RGB): number {
  return (rgb[0] << 16) | (rgb[1] << 8) | rgb[2];
}

export function css(rgb: RGB, alpha = 1): string {
  return alpha >= 1
    ? `rgb(${rgb[0]},${rgb[1]},${rgb[2]})`
    : `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${alpha})`;
}

/** Mix two palette colors in linear space; t=0 → a, t=1 → b. */
export function mix(a: RGB, b: RGB, t: number): RGB {
  const u = Math.max(0, Math.min(1, t));
  return [
    Math.round(a[0] + (b[0] - a[0]) * u),
    Math.round(a[1] + (b[1] - a[1]) * u),
    Math.round(a[2] + (b[2] - a[2]) * u),
  ];
}

/**
 * Portfolio validation — parity with `validate_palette_integrity()` in Python.
 * Returns [ok, message].
 */
export function validatePaletteIntegrity(): [boolean, string] {
  const chars = PALETTE_CHARS;
  if (chars.length !== 64) return [false, `palette has ${chars.length} entries, expected 64`];
  if (new Set(chars).size !== 64) return [false, 'duplicate chars in palette'];
  for (const ch of chars) {
    const rgb = PALETTE[ch];
    if (!Array.isArray(rgb) || rgb.length !== 3) {
      return [false, `char ${ch} has non-RGB-tuple color`];
    }
    for (const v of rgb) {
      if (!Number.isInteger(v) || v < 0 || v > 255) {
        return [false, `char ${ch} color out of [0,255]`];
      }
    }
  }
  return [true, 'ok'];
}
