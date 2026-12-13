/**
 * VOID HUNTER 3D — procedural geometry toolkit.
 *
 * Nothing in this game is a downloaded model. Every hull, wing, nacelle and
 * greeble is generated in code, which keeps the build asset-free and lets the
 * palette drive the look directly.
 *
 * The important idea here is `paint()`: instead of a flat vertex color we ramp
 * color by *height* and *facing*, so every surface gets a free top-lit gradient
 * and a darker belly. That single trick is most of the difference between
 * "untextured primitive" and "designed hull".
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { RGB } from '../../core/palette';

export type { RGB };
export type V3 = [number, number, number];

// ---------------------------------------------------------------------------
// Color helpers
// ---------------------------------------------------------------------------

export function toColor(rgb: RGB, scale = 1): THREE.Color {
  return new THREE.Color().setRGB(
    Math.min(1, (rgb[0] / 255) * scale),
    Math.min(1, (rgb[1] / 255) * scale),
    Math.min(1, (rgb[2] / 255) * scale),
  );
}

export function mixRgb(a: RGB, b: RGB, t: number): RGB {
  const u = Math.max(0, Math.min(1, t));
  return [
    a[0] + (b[0] - a[0]) * u,
    a[1] + (b[1] - a[1]) * u,
    a[2] + (b[2] - a[2]) * u,
  ];
}

export function shadeRgb(c: RGB, k: number): RGB {
  return [
    Math.max(0, Math.min(255, c[0] * k)),
    Math.max(0, Math.min(255, c[1] * k)),
    Math.max(0, Math.min(255, c[2] * k)),
  ];
}

// ---------------------------------------------------------------------------
// Geometry transforms (all in-place, return the same geometry for chaining)
// ---------------------------------------------------------------------------

export function xform(
  geo: THREE.BufferGeometry,
  opts: {
    pos?: V3;
    rot?: V3;
    scale?: V3 | number;
  },
): THREE.BufferGeometry {
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler(...(opts.rot ?? [0, 0, 0]));
  q.setFromEuler(e);
  const s =
    typeof opts.scale === 'number'
      ? new THREE.Vector3(opts.scale, opts.scale, opts.scale)
      : new THREE.Vector3(...(opts.scale ?? [1, 1, 1]));
  m.compose(new THREE.Vector3(...(opts.pos ?? [0, 0, 0])), q, s);
  geo.applyMatrix4(m);
  return geo;
}

export function flatShade(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  // Polyhedron primitives (octahedron, tetrahedron, …) are already
  // non-indexed, and calling toNonIndexed() on those makes three.js log a
  // warning per call — which is one warning per hull, times every hull.
  return geo.index ? geo.toNonIndexed() : geo;
}

/**
 * Assign vertex colors.
 *
 * @param geo     target geometry
 * @param fn      (localPos, normal, index) => RGB
 */
export function paint(
  geo: THREE.BufferGeometry,
  fn: (p: THREE.Vector3, n: THREE.Vector3, i: number) => RGB,
): THREE.BufferGeometry {
  const nonIndexed = geo.index ? geo.toNonIndexed() : geo;
  const pos = nonIndexed.getAttribute('position');
  const nrm = nonIndexed.getAttribute('normal');
  const colors = new Float32Array(pos.count * 3);
  const p = new THREE.Vector3();
  const n = new THREE.Vector3();
  const col = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i);
    if (nrm) n.fromBufferAttribute(nrm, i);
    const rgb = fn(p, n, i);
    col.setRGB(rgb[0] / 255, rgb[1] / 255, rgb[2] / 255);
    colors[i * 3 + 0] = col.r;
    colors[i * 3 + 1] = col.g;
    colors[i * 3 + 2] = col.b;
  }
  nonIndexed.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return nonIndexed;
}

/** Flat-fill every vertex with one color (still produces hard faceting). */
export function fill(geo: THREE.BufferGeometry, rgb: RGB): THREE.BufferGeometry {
  return paint(flatShade(geo), () => rgb);
}

// ---------------------------------------------------------------------------
// Primitive builders (flat-shaded, non-indexed, with vertex colors)
// ---------------------------------------------------------------------------

export function box(w: number, h: number, d: number): THREE.BufferGeometry {
  return flatShade(new THREE.BoxGeometry(w, h, d));
}

/** A box whose top face is scaled — a wedge / truncated pyramid. */
export function taper(
  w: number,
  h: number,
  d: number,
  topScaleX: number,
  topScaleZ: number,
): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d).toNonIndexed();
  const pos = g.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    if (y > 0) {
      pos.setX(i, pos.getX(i) * topScaleX);
      pos.setZ(i, pos.getZ(i) * topScaleZ);
    }
  }
  g.computeVertexNormals();
  return g;
}

export function cone(r: number, h: number, seg = 8): THREE.BufferGeometry {
  return flatShade(new THREE.ConeGeometry(r, h, seg, 1));
}

export function cyl(
  rt: number,
  rb: number,
  h: number,
  seg = 10,
  open = false,
): THREE.BufferGeometry {
  return flatShade(new THREE.CylinderGeometry(rt, rb, h, seg, 1, open));
}

export function sphere(r: number, seg = 10): THREE.BufferGeometry {
  return flatShade(new THREE.SphereGeometry(r, seg, Math.max(4, seg >> 1)));
}

export function octa(r: number, detail = 0): THREE.BufferGeometry {
  return flatShade(new THREE.OctahedronGeometry(r, detail));
}

export function torus(r: number, tube: number, radial = 8, tubular = 16): THREE.BufferGeometry {
  return flatShade(new THREE.TorusGeometry(r, tube, radial, tubular));
}

/**
 * Extrude a 2D outline along Z, capped. This is the workhorse for wings and
 * hull silhouettes — a polygon in the XY plane becomes a solid slab.
 *
 * @param pts    outline in XY (CCW), in object units
 * @param depth  extrusion depth along Z
 */
export function extrude(pts: V2[], depth: number): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) shape.lineTo(pts[i][0], pts[i][1]);
  shape.closePath();
  const g = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: false,
    curveSegments: 4,
  });
  // Center on Z so the slab straddles the origin.
  g.translate(0, 0, -depth / 2);
  g.computeVertexNormals();
  return flatShade(g);
}

export type V2 = [number, number];

/** Mirror a geometry across the YZ plane, merging both halves. */
export function mirrorX(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = geo.clone();
  g.scale(-1, 1, 1);
  const idx = g.getIndex();
  if (idx) {
    // Flipping X inverts winding — restore it. The concrete array types let
    // us actually write through the cast; ArrayLike would be read-only.
    const arr = idx.array as Uint32Array | Uint16Array | Uint8Array;
    for (let i = 0; i < arr.length; i += 3) {
      const t = arr[i];
      arr[i] = arr[i + 2];
      arr[i + 2] = t;
    }
    idx.needsUpdate = true;
  } else {
    // Non-indexed: swap vertex 0 and 2 of every triangle.
    for (const name of ['position', 'normal', 'color', 'uv'] as const) {
      const a = g.getAttribute(name);
      if (!a) continue;
      const arr = a.array as Float32Array;
      const sz = a.itemSize;
      for (let i = 0; i < a.count; i += 3) {
        for (let k = 0; k < sz; k++) {
          const i0 = i * sz + k;
          const i2 = (i + 2) * sz + k;
          const t = arr[i0];
          arr[i0] = arr[i2];
          arr[i2] = t;
        }
        a.setX(0, a.getX(0));
      }
      a.needsUpdate = true;
    }
  }
  g.computeVertexNormals();
  return g;
}

/** Merge a list of geometries into one draw call. All must be non-indexed. */
export function merge(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const clean = geos.filter((g) => g && g.getAttribute('position'));
  for (const g of clean) {
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    if (!g.getAttribute('color')) fill(g, [255, 255, 255]);
    // Drop attributes that are not shared across the batch.
    for (const key of Object.keys(g.attributes)) {
      if (key !== 'position' && key !== 'normal' && key !== 'color') g.deleteAttribute(key);
    }
    g.clearGroups();
  }
  if (clean.length === 0) return new THREE.BufferGeometry();
  if (clean.length === 1) return clean[0];
  const m = mergeGeometries(clean, false);
  if (!m) throw new Error('geometry merge failed');
  m.computeBoundingSphere();
  return m;
}

/**
 * Scatter small boxes over a hull as surface greebles. Real spacecraft are
 * mostly greebles; a handful of raised blocks reads as "engineered" and costs
 * almost nothing.
 */
export function greeble(
  opts: {
    count: number;
    /** Region to scatter within (object space AABB). */
    region: { x: [number, number]; y: [number, number]; z: [number, number] };
    /** Base block size; each axis is jittered per greeble. */
    size: V3;
    color: RGB;
    seed?: number;
  },
): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  let s = opts.seed ?? 1;
  const rnd = () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
  for (let i = 0; i < opts.count; i++) {
    const w = opts.size[0] * (0.5 + rnd());
    const h = opts.size[1] * (0.5 + rnd());
    const d = opts.size[2] * (0.5 + rnd());
    const g = box(w, h, d);
    const x = opts.region.x[0] + rnd() * (opts.region.x[1] - opts.region.x[0]);
    const y = opts.region.y[0] + rnd() * (opts.region.y[1] - opts.region.y[0]);
    const z = opts.region.z[0] + rnd() * (opts.region.z[1] - opts.region.z[0]);
    xform(g, { pos: [x, y, z], rot: [0, 0, (rnd() - 0.5) * 0.4] });
    out.push(fill(g, shadeRgb(opts.color, 0.55 + rnd() * 0.35)));
  }
  return out;
}

// ---------------------------------------------------------------------------
// Composite helpers
// ---------------------------------------------------------------------------

/**
 * Height-and-facing ramp used by most hulls:
 *   belly (dark) -> mid (base) -> deck (light), plus a facing term.
 */
export function hullPaint(
  base: RGB,
  opts?: {
    /** Height at which the ramp reaches full base color. */
    y0?: number;
    y1?: number;
    belly?: number;
    deck?: number;
    /** Extra darkening on downward-facing surfaces. */
    under?: number;
  },
): (p: THREE.Vector3, n: THREE.Vector3, i: number) => RGB {
  const y0 = opts?.y0 ?? -0.5;
  const y1 = opts?.y1 ?? 0.5;
  const belly = opts?.belly ?? 0.38;
  const deck = opts?.deck ?? 1.28;
  const under = opts?.under ?? 0.3;

  return (p, n) => {
    const h = Math.max(0, Math.min(1, (p.y - y0) / (y1 - y0)));
    let k = belly + (deck - belly) * h;
    if (n.y < 0) k *= 1 - under * Math.min(1, -n.y);
    if (n.y > 0.7) k *= 1.06;
    return shadeRgb(base, k);
  };
}
