/**
 * Seeded RNG — mulberry32.
 *
 * Port of `src/roguelike/rng.py`. Deterministic across runs given a seed, which
 * is what makes VOID HUNTER's roguelike mode reproducible: same seed, same
 * level layout, same wave order.
 */
export class Rng {
  private s: number;

  constructor(seed: number | string) {
    this.s = typeof seed === 'string' ? Rng.hashString(seed) : seed >>> 0;
    // Avoid the degenerate zero state.
    if (this.s === 0) this.s = 0x9e3779b9;
  }

  static hashString(str: string): number {
    let h = 2166136261 >>> 0;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  /** Uniform float in [0, 1). */
  next(): number {
    this.s = (this.s + 0x6d2b79f5) >>> 0;
    let t = this.s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /** Uniform float in [min, max). */
  range(min: number, max: number): number {
    return min + this.next() * (max - min);
  }

  /** Uniform integer in [min, max] inclusive. */
  int(min: number, max: number): number {
    return Math.floor(this.range(min, max + 1));
  }

  bool(chance = 0.5): boolean {
    return this.next() < chance;
  }

  pick<T>(arr: readonly T[]): T {
    return arr[Math.floor(this.next() * arr.length)];
  }

  /** Fisher–Yates, in place, deterministic. */
  shuffle<T>(arr: T[]): T[] {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(this.next() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }

  /** Roughly normal via sum of 3 uniforms; cheap and good enough for juice. */
  gauss(mean = 0, spread = 1): number {
    return mean + ((this.next() + this.next() + this.next()) / 1.5 - 1) * spread;
  }

  /** Random unit direction on the XY plane. */
  dir2D(): { x: number; y: number } {
    const a = this.next() * Math.PI * 2;
    return { x: Math.cos(a), y: Math.sin(a) };
  }

  /** Snap a seed into a human-shareable word-ish label. */
  static label(seed: number): string {
    return seed.toString(36).toUpperCase().padStart(6, '0').slice(-6);
  }
}
