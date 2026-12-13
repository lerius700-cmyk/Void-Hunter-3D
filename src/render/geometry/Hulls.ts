/**
 * VOID HUNTER 3D — hull library.
 *
 * Every ship in the game is generated here. The design language is shared:
 *   - nose points +Y (up-screen, into the incoming fire)
 *   - wings spread along X, engines at the -Y tail
 *   - a three-tone ramp (dark belly / base / bright deck) from `hullPaint`
 *   - a contrasting canopy and emissive engine cores so the silhouette reads
 *     instantly at gameplay distance
 *
 * Each builder returns body geometry (cel-shaded + outlined) and glow geometry
 * (drawn additively so it feeds the bloom pass).
 */
import * as THREE from 'three';
import {
  box,
  cyl,
  cone,
  extrude,
  fill,
  greeble,
  hullPaint,
  merge,
  mirrorX,
  octa,
  paint,
  shadeRgb,
  sphere,
  taper,
  torus,
  xform,
  type RGB,
  type V2,
} from './Build';
import type { EnemyKind } from '../../sim/types';
import { PALETTE as P } from '../../core/palette';

export interface Hull {
  /** Cel-shaded, outlined body. */
  body: THREE.BufferGeometry;
  /** Additive emissive geometry (engines, cores, eyes). */
  glow: THREE.BufferGeometry;
  /** Approximate collision radius in object units. */
  radius: number;
  /** Emissive anchor points (engine nozzles), local space. */
  engines: { x: number; y: number; z: number }[];
}

const EMPTY: THREE.BufferGeometry = new THREE.BufferGeometry();

// ===========================================================================
// PLAYER SHIPS — 5 chassis, matching the original game's 5-nave selector
// ===========================================================================

export type PlayerChassis = 'arwing' | 'vulcan' | 'lance' | 'wraith' | 'titan';

export const PLAYER_CHASSIS: PlayerChassis[] = ['arwing', 'vulcan', 'lance', 'wraith', 'titan'];

const PLAYER_TINT: Record<PlayerChassis, { hull: RGB; accent: RGB; trim: RGB }> = {
  arwing: { hull: [235, 235, 245], accent: [60, 130, 240], trim: [40, 40, 80] },
  vulcan: { hull: [240, 180, 100], accent: [255, 100, 40], trim: [140, 60, 30] },
  lance: { hull: [200, 255, 230], accent: [80, 220, 200], trim: [30, 120, 110] },
  wraith: { hull: [200, 180, 240], accent: [220, 120, 255], trim: [80, 40, 120] },
  titan: { hull: [255, 220, 160], accent: [255, 200, 80], trim: [140, 100, 30] },
};

function playerHull(chassis: PlayerChassis): Hull {
  const t = PLAYER_TINT[chassis];
  const body: THREE.BufferGeometry[] = [];
  const glow: THREE.BufferGeometry[] = [];
  const engines: Hull['engines'] = [];
  const paint3 = hullPaint(t.hull, { y0: -1.1, y1: 1.0, belly: 0.36, deck: 1.24 });

  // ---- Common: cockpit canopy, tinted with the accent.
  const canopy = (x: number, y: number, s = 1) => {
    const g = taper(0.3 * s, 0.62 * s, 0.5 * s, 0.45, 0.45);
    xform(g, { pos: [x, y, 0.16] });
    return fill(g, shadeRgb(t.accent, 1.1));
  };

  switch (chassis) {
    case 'arwing': {
      // Forward-swept interceptor in the Starfox family. Generic geometry
      // (no specific copyrighted silhouette); the cues — quad engines, a
      // notched angular wing, a long pointed nose — are what read as the
      // family resemblance.
      // Slimmer and sharper: the fuselage is narrower (0.52 -> 0.34 wide, 0.9 ->
      // 0.66 deep), longer (2.3 -> 2.7), and tapers harder toward the nose
      // (topScale 0.16 -> 0.12). `taper` scales the TOP face, so the hull is
      // widest at the engine section and comes to a near-point at the front.
      const fuse = taper(0.34, 2.7, 0.66, 0.12, 0.24);
      xform(fuse, { pos: [0, 0.1, 0] });
      body.push(paint(fuse, paint3));

      // Longer, finer nose cone — a needle rather than a stub.
      const nose = cone(0.085, 1.1, 6);
      xform(nose, { pos: [0, 1.62, 0.1] });
      body.push(paint(nose, paint3));

      // Notched swept wing: 5-point polygon with a long forward leading
      // edge that steps back hard at mid-wing, a pointed tip, and a straight
      // trailing edge. The mid-wing step is the read — a smooth 4-point delta
      // says "generic sci-fi," the 5-point with the step says "military
      // interceptor."
      const wing: V2[] = [
        [0.05, 0.62],   // root leading, well forward
        [0.80, 0.18],   // mid-leading: the step
        [1.45, -0.42],  // outer leading, sweeping back
        [1.86, -1.14],  // tip — longer and finer than before
        [0.22, -0.58],  // root trailing
      ];
      // Arwing wings in atmosphere mode are paper-thin fins, not chunky plates.
      // 0.06 read as a thin swept surface; 0.04 is thinner still, so the wing
      // keeps its line even edge-on when the ship banks.
      const wl = extrude(wing, 0.04);
      const wr = mirrorX(wl);
      body.push(paint(wl, paint3), paint(wr, paint3));

      // Wing-tip winglet, repositioned to the new tip.
      const tip = extrude(
        [
          [0, 0],
          [0.30, -0.05],
          [0.23, -0.80],
          [0, -0.60],
        ],
        0.035,
      );
      xform(tip, { pos: [1.74, -0.58, 0.0] });
      // Same paper-thin logic as the wing proper: the winglet at 0.13 read as
      // a chunky fin, 0.035 makes it read as a folded metal edge.
      body.push(fill(tip, t.trim), fill(mirrorX(tip), t.trim));

      body.push(canopy(0, 0.5, 0.9));

      // V-tail: two thin diverging stabilisers, each with an integrated engine.
      // Geometry matches the wing's plate-thin construction so the silhouette
      // stays consistent end-to-end.
      const vFin: V2[] = [
        [0.00,  0.32],
        [0.48, -0.34],
        [0.82, -1.20],
        [0.04, -0.92],
      ];
      const vDepth = 0.04;
      // Mirror the left fin's geometry so the tips end up on opposite sides of
      // the centreline. With both rotations at -35° the geometry mirrors the
      // polygon's tip across the Y axis, giving a wide mirrored V at the rear.
      const vFinL = mirrorX(extrude(vFin, vDepth));
      xform(vFinL, { pos: [-0.30, -1.05, -0.02], rot: [0, 0, THREE.MathUtils.degToRad(-35)] });
      const vFinR = extrude(vFin, vDepth);
      xform(vFinR, { pos: [+0.30, -1.05, -0.02], rot: [0, 0, THREE.MathUtils.degToRad( 35)] });
      body.push(paint(vFinL, paint3), paint(vFinR, paint3));

      // Quad engines: two pairs, inboard at the wing root and outboard
      // further along the wing. Each is a tube behind the wing (z = -0.08)
      // with a glow ring at the back; the wing occludes the front half, so
      // there is no need to thread the cylinder around the wing plane.
      // Inboard pair lives inside the V-tail fins, outboard pair stays where
      // it is. Same 4 glows, same quad read, but the engines are integrated
      // into the tail fins instead of hanging in pairs behind the wings.
      const enginePositions: [number, number, number][] = [
        [-0.34, -1.10, -0.08],
        [ 0.34, -1.10, -0.08],
        [-1.10, -0.95, -0.08],
        [ 1.10, -0.95, -0.08],
      ];
      for (const [ex, ey, ez] of enginePositions) {
        // Slight nozzle taper — wider at the back, like a real rocket bell.
        // Slimmer than the 0.13/0.16 it replaced, to match the thinner hull.
        const nac = cyl(0.105, 0.13, 0.58, 8);
        xform(nac, { pos: [ex, ey, ez] });
        body.push(paint(nac, (p) => shadeRgb(t.hull, 0.55 + 0.3 * (p.y + 1.2))));

        const ring = torus(0.13, 0.04, 5, 10);
        const ringY = ey - 0.26;
        xform(ring, { pos: [ex, ringY, ez], rot: [Math.PI / 2, 0, 0] });
        glow.push(fill(ring, t.accent));

        const core = cyl(0.085, 0.085, 0.07, 8);
        xform(core, { pos: [ex, ringY + 0.02, ez] });
        glow.push(fill(core, [255, 255, 255]));
        engines.push({ x: ex, y: ringY, z: ez });
      }
      break;
    }

    case 'vulcan': {
      // Broad-shouldered gunship.
      const fuse = taper(0.78, 2.1, 1.1, 0.3, 0.45);
      xform(fuse, { pos: [0, 0.0, 0] });
      body.push(paint(fuse, paint3));

      const plate: V2[] = [
        [0.1, 0.7],
        [1.6, 0.25],
        [1.75, -0.7],
        [0.3, -0.95],
      ];
      const pl = extrude(plate, 0.3);
      body.push(paint(pl, paint3), paint(mirrorX(pl), paint3));

      // Hardpoint pods.
      for (const sx of [-1.2, 1.2]) {
        const pod = cyl(0.22, 0.26, 0.8, 8);
        xform(pod, { pos: [sx, -0.1, -0.05] });
        body.push(fill(pod, t.trim));
        const tip = cone(0.24, 0.5, 6);
        xform(tip, { pos: [sx, 0.4, -0.05] });
        body.push(fill(tip, shadeRgb(t.trim, 1.4)));
        const muzz = cyl(0.08, 0.08, 0.12, 6);
        xform(muzz, { pos: [sx, 0.66, -0.05] });
        glow.push(fill(muzz, t.accent));
      }

      body.push(canopy(0, 0.55, 1.1));

      for (const sx of [-0.32, 0.32]) {
        const ring = torus(0.26, 0.07, 5, 10);
        xform(ring, { pos: [sx, -1.05, 0], rot: [Math.PI / 2, 0, 0] });
        glow.push(fill(ring, t.accent));
        const core = cyl(0.16, 0.16, 0.12, 8);
        xform(core, { pos: [sx, -1.03, 0] });
        glow.push(fill(core, [255, 250, 235]));
        engines.push({ x: sx, y: -1.05, z: 0 });
      }
      // Dorsal spine greebles.
      body.push(
        ...greeble({ count: 3, region: { x: [-0.3, 0.3], y: [-0.6, 0.4], z: [0.3, 0.6] }, size: [0.22, 0.22, 0.2], color: t.trim, seed: 7 }),
      );
      break;
    }

    case 'lance': {
      // Sleek needle with forward canards.
      const fuse = taper(0.42, 3.0, 0.7, 0.1, 0.24);
      xform(fuse, { pos: [0, 0.15, 0] });
      body.push(paint(fuse, paint3));

      const needle = cone(0.1, 1.0, 5);
      xform(needle, { pos: [0, 1.95, 0.05] });
      body.push(fill(needle, shadeRgb(t.hull, 1.15)));

      const canard: V2[] = [
        [0.05, 0.5],
        [0.95, 0.15],
        [1.0, -0.3],
        [0.1, -0.35],
      ];
      const c1 = extrude(canard, 0.12);
      xform(c1, { pos: [0, 0.75, 0.05] });
      body.push(fill(c1, t.trim), fill(mirrorX(c1), t.trim));

      const main: V2[] = [
        [0.05, 0.1],
        [1.6, -0.8],
        [1.7, -1.1],
        [0.2, -0.95],
      ];
      const w = extrude(main, 0.13);
      body.push(paint(w, paint3), paint(mirrorX(w), paint3));

      body.push(canopy(0, 0.7, 0.8));

      const ring = torus(0.22, 0.06, 5, 12);
      xform(ring, { pos: [0, -1.3, 0], rot: [Math.PI / 2, 0, 0] });
      glow.push(fill(ring, t.accent));
      const core = cyl(0.15, 0.15, 0.14, 10);
      xform(core, { pos: [0, -1.28, 0] });
      glow.push(fill(core, [255, 255, 255]));
      engines.push({ x: 0, y: -1.3, z: 0 });
      break;
    }

    case 'wraith': {
      // Angular stealth interceptor, near-black body with violet edges.
      const fuse = octa(0.85, 0);
      xform(fuse, { pos: [0, 0.15, 0], scale: [0.62, 1.35, 0.55] });
      body.push(paint(fuse, (p) => shadeRgb(t.hull, 0.42 + 0.3 * (p.y * 0.5 + 0.5))));

      const blade: V2[] = [
        [0.0, 0.75],
        [1.45, -0.35],
        [1.15, -0.95],
        [0.0, -0.6],
      ];
      const b = extrude(blade, 0.1);
      xform(b, { pos: [0, 0, -0.02] });
      body.push(fill(b, shadeRgb(t.hull, 0.3)), fill(mirrorX(b), shadeRgb(t.hull, 0.3)));

      const edge: V2[] = [
        [0.0, 0.78],
        [1.42, -0.33],
        [1.3, -0.5],
        [0.0, 0.62],
      ];
      const e = extrude(edge, 0.12);
      body.push(fill(e, t.accent), fill(mirrorX(e), t.accent));

      body.push(canopy(0, 0.35, 0.7));

      for (const sx of [-0.3, 0.3]) {
        const ring = torus(0.17, 0.045, 5, 10);
        xform(ring, { pos: [sx, -1.0, 0], rot: [Math.PI / 2, 0, 0] });
        glow.push(fill(ring, t.accent));
        engines.push({ x: sx, y: -1.0, z: 0 });
      }
      break;
    }

    case 'titan': {
      // Heavy command cruiser.
      const fuse = taper(1.0, 2.4, 1.4, 0.34, 0.5);
      xform(fuse, { pos: [0, 0.05, 0] });
      body.push(paint(fuse, paint3));

      const wing: V2[] = [
        [0.15, 0.85],
        [1.9, 0.1],
        [2.05, -0.9],
        [0.35, -1.05],
      ];
      const w = extrude(wing, 0.34);
      body.push(paint(w, paint3), paint(mirrorX(w), paint3));

      const nose = taper(0.5, 0.9, 0.6, 0.2, 0.3);
      xform(nose, { pos: [0, 1.6, 0.1] });
      body.push(fill(nose, shadeRgb(t.hull, 1.2)));

      for (const sx of [-0.55, 0.55]) {
        const nac = cyl(0.3, 0.34, 1.1, 8);
        xform(nac, { pos: [sx, -0.9, -0.1] });
        body.push(paint(nac, (p) => shadeRgb(t.hull, 0.5 + 0.3 * (p.y + 1.1))));
        const ring = torus(0.31, 0.08, 5, 10);
        xform(ring, { pos: [sx, -1.42, -0.1], rot: [Math.PI / 2, 0, 0] });
        glow.push(fill(ring, t.accent));
        const core = cyl(0.2, 0.2, 0.12, 8);
        xform(core, { pos: [sx, -1.4, -0.1] });
        glow.push(fill(core, [255, 255, 255]));
        engines.push({ x: sx, y: -1.42, z: -0.1 });
      }
      body.push(canopy(0, 0.6, 1.2));
      body.push(
        ...greeble({ count: 5, region: { x: [-0.9, 0.9], y: [-0.8, 0.3], z: [0.45, 0.75] }, size: [0.25, 0.2, 0.18], color: t.trim, seed: 13 }),
      );
      break;
    }
  }

  // Tail accent stripe so the ship reads as "ours" at a glance.
  const stripe = box(0.66, 0.1, 0.95);
  xform(stripe, { pos: [0, -0.35, -0.02] });
  body.push(fill(stripe, t.accent));

  return { body: merge(body), glow: merge(glow), radius: 1.15, engines };
}

const playerCache = new Map<PlayerChassis, Hull>();
export function getPlayerHull(chassis: PlayerChassis): Hull {
  let h = playerCache.get(chassis);
  if (!h) {
    h = playerHull(chassis);
    playerCache.set(chassis, h);
  }
  return h;
}

// ===========================================================================
// ENEMIES
// ===========================================================================

function scoutHull(c: [RGB, RGB, RGB]): Hull {
  const body: THREE.BufferGeometry[] = [];
  const glow: THREE.BufferGeometry[] = [];
  const engines: Hull['engines'] = [];
  const p3 = hullPaint(c[0], { y0: -0.7, y1: 0.6, belly: 0.42, deck: 1.2 });

  const fuse = taper(0.5, 1.5, 0.7, 0.35, 0.5);
  body.push(paint(fuse, p3));

  const nose = cone(0.18, 0.6, 5);
  xform(nose, { pos: [0, 0.95, 0] });
  body.push(fill(nose, shadeRgb(c[0], 1.15)));

  const wing: V2[] = [
    [0.05, 0.3],
    [0.9, -0.2],
    [0.85, -0.5],
    [0.1, -0.45],
  ];
  const w = extrude(wing, 0.12);
  body.push(fill(w, c[1]), fill(mirrorX(w), c[1]));

  const eye = sphere(0.15, 8);
  xform(eye, { pos: [0, 0.25, 0.33] });
  glow.push(fill(eye, c[2]));

  for (const sx of [-0.22, 0.22]) {
    const ring = torus(0.13, 0.04, 5, 8);
    xform(ring, { pos: [sx, -0.72, 0], rot: [Math.PI / 2, 0, 0] });
    glow.push(fill(ring, c[2]));
    engines.push({ x: sx, y: -0.72, z: 0 });
  }
  return { body: merge(body), glow: merge(glow), radius: 0.6, engines };
}

function cruiserHull(c: [RGB, RGB, RGB]): Hull {
  const body: THREE.BufferGeometry[] = [];
  const glow: THREE.BufferGeometry[] = [];
  const engines: Hull['engines'] = [];
  const p3 = hullPaint(c[0], { y0: -1.0, y1: 0.9, belly: 0.4, deck: 1.22 });

  const hull = taper(0.8, 2.0, 1.1, 0.4, 0.55);
  body.push(paint(hull, p3));

  const prow = cone(0.28, 0.8, 6);
  xform(prow, { pos: [0, 1.35, 0] });
  body.push(fill(prow, shadeRgb(c[0], 1.18)));

  const wing: V2[] = [
    [0.1, 0.7],
    [1.35, 0.1],
    [1.4, -0.65],
    [0.2, -0.85],
  ];
  const w = extrude(wing, 0.22);
  body.push(paint(w, p3), paint(mirrorX(w), p3));

  const bridge = box(0.44, 0.3, 0.5);
  xform(bridge, { pos: [0, 0.5, 0.3] });
  glow.push(fill(bridge, c[2]));

  for (const sx of [-0.34, 0.34]) {
    const nac = cyl(0.17, 0.2, 0.7, 8);
    xform(nac, { pos: [sx, -0.95, 0] });
    body.push(fill(nac, shadeRgb(c[1], 0.8)));
    const ring = torus(0.18, 0.05, 5, 8);
    xform(ring, { pos: [sx, -1.28, 0], rot: [Math.PI / 2, 0, 0] });
    glow.push(fill(ring, c[2]));
    engines.push({ x: sx, y: -1.28, z: 0 });
  }
  return { body: merge(body), glow: merge(glow), radius: 0.95, engines };
}

function heavyHull(c: [RGB, RGB, RGB]): Hull {
  const body: THREE.BufferGeometry[] = [];
  const glow: THREE.BufferGeometry[] = [];
  const engines: Hull['engines'] = [];
  const p3 = hullPaint(c[0], { y0: -1.2, y1: 1.0, belly: 0.36, deck: 1.2 });

  const hull = taper(1.25, 2.1, 1.5, 0.55, 0.6);
  body.push(paint(hull, p3));

  // Armored prow.
  const prow = taper(0.9, 0.9, 1.0, 0.3, 0.4);
  xform(prow, { pos: [0, 1.4, 0] });
  body.push(fill(prow, c[1]));

  const shoulder: V2[] = [
    [0.2, 0.9],
    [1.7, 0.2],
    [1.8, -0.8],
    [0.3, -1.0],
  ];
  const w = extrude(shoulder, 0.42);
  body.push(paint(w, p3), paint(mirrorX(w), p3));

  // Turret barbs.
  for (const sx of [-1.1, 1.1]) {
    const barb = cone(0.2, 0.7, 5);
    xform(barb, { pos: [sx, 0.5, 0.1] });
    body.push(fill(barb, c[2]));
  }

  const core = sphere(0.26, 8);
  xform(core, { pos: [0, 0.2, 0.7] });
  glow.push(fill(core, c[2]));

  for (const sx of [-0.45, 0.45]) {
    const ring = torus(0.26, 0.08, 5, 10);
    xform(ring, { pos: [sx, -1.05, 0], rot: [Math.PI / 2, 0, 0] });
    glow.push(fill(ring, c[2]));
    engines.push({ x: sx, y: -1.05, z: 0 });
  }
  body.push(
    ...greeble({ count: 4, region: { x: [-0.8, 0.8], y: [-0.8, 0.6], z: [0.55, 0.8] }, size: [0.3, 0.25, 0.2], color: c[1], seed: 21 }),
  );
  return { body: merge(body), glow: merge(glow), radius: 1.4, engines };
}

function kamikazeHull(c: [RGB, RGB, RGB]): Hull {
  const body: THREE.BufferGeometry[] = [];
  const glow: THREE.BufferGeometry[] = [];
  const engines: Hull['engines'] = [];

  // A forward-raked spike with a burning core: reads as "danger" instantly.
  const spike = cone(0.42, 1.7, 7);
  xform(spike, { pos: [0, 0.3, 0], rot: [Math.PI, 0, 0] });
  body.push(paint(spike, (p) => shadeRgb(c[0], 0.55 + 0.5 * (p.y + 0.8))));

  const fin: V2[] = [
    [0.0, 0.2],
    [0.7, -0.5],
    [0.0, -0.7],
  ];
  const f = extrude(fin, 0.1);
  body.push(fill(f, c[1]), fill(mirrorX(f), c[1]));

  const core = sphere(0.3, 8);
  xform(core, { pos: [0, -0.4, 0] });
  glow.push(fill(core, c[2]));
  const ring = torus(0.28, 0.07, 5, 10);
  xform(ring, { pos: [0, -0.62, 0], rot: [Math.PI / 2, 0, 0] });
  glow.push(fill(ring, c[2]));
  engines.push({ x: 0, y: -0.62, z: 0 });
  return { body: merge(body), glow: merge(glow), radius: 0.65, engines };
}

function droneHull(c: [RGB, RGB, RGB]): Hull {
  const body: THREE.BufferGeometry[] = [];
  const glow: THREE.BufferGeometry[] = [];
  const engines: Hull['engines'] = [];

  const shell = octa(0.5, 0);
  xform(shell, { pos: [0, 0, 0], scale: [1, 0.9, 1] });
  body.push(paint(shell, (p) => shadeRgb(c[0], 0.5 + 0.4 * (p.y + 0.5))));

  const eye = sphere(0.16, 8);
  xform(eye, { pos: [0, 0, 0.4] });
  glow.push(fill(eye, c[2]));

  const ring = torus(0.4, 0.05, 4, 10);
  xform(ring, { pos: [0, 0, 0], rot: [0, 0, 0] });
  body.push(fill(ring, c[1]));

  const thr = cyl(0.1, 0.12, 0.14, 6);
  xform(thr, { pos: [0, -0.45, 0] });
  glow.push(fill(thr, c[2]));
  engines.push({ x: 0, y: -0.45, z: 0 });
  return { body: merge(body), glow: merge(glow), radius: 0.5, engines };
}

function sniperHull(c: [RGB, RGB, RGB]): Hull {
  const body: THREE.BufferGeometry[] = [];
  const glow: THREE.BufferGeometry[] = [];
  const engines: Hull['engines'] = [];
  const p3 = hullPaint(c[0], { y0: -1.0, y1: 0.8, belly: 0.38, deck: 1.2 });

  const hull = taper(0.5, 1.8, 0.7, 0.3, 0.45);
  body.push(paint(hull, p3));

  // Long targeting barrel.
  const barrel = cyl(0.09, 0.11, 1.3, 8);
  xform(barrel, { pos: [0, 1.35, 0] });
  body.push(fill(barrel, c[1]));
  const lens = sphere(0.15, 8);
  xform(lens, { pos: [0, 2.0, 0] });
  glow.push(fill(lens, c[2]));

  const wing: V2[] = [
    [0.05, 0.4],
    [1.0, -0.35],
    [0.95, -0.65],
    [0.1, -0.6],
  ];
  const w = extrude(wing, 0.12);
  body.push(fill(w, c[1]), fill(mirrorX(w), c[1]));

  const ring = torus(0.2, 0.06, 5, 10);
  xform(ring, { pos: [0, -0.95, 0], rot: [Math.PI / 2, 0, 0] });
  glow.push(fill(ring, c[2]));
  engines.push({ x: 0, y: -0.95, z: 0 });
  return { body: merge(body), glow: merge(glow), radius: 0.75, engines };
}

function turretHull(c: [RGB, RGB, RGB]): Hull {
  const body: THREE.BufferGeometry[] = [];
  const glow: THREE.BufferGeometry[] = [];
  const engines: Hull['engines'] = [];

  const base = cyl(0.72, 0.85, 0.5, 10);
  xform(base, { pos: [0, -0.5, 0] });
  body.push(paint(base, (p) => shadeRgb(c[0], 0.5 + 0.4 * (p.y + 0.75))));

  const dome = sphere(0.62, 10);
  xform(dome, { pos: [0, -0.05, 0], scale: [1, 0.75, 1] });
  body.push(paint(dome, (p) => shadeRgb(c[1], 0.55 + 0.4 * (p.y + 0.5))));

  const eye = sphere(0.2, 8);
  xform(eye, { pos: [0, 0.1, 0.45] });
  glow.push(fill(eye, c[2]));

  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const barrel = cyl(0.08, 0.1, 0.7, 6);
    xform(barrel, { pos: [Math.cos(a) * 0.55, 0.1, Math.sin(a) * 0.55], rot: [Math.PI / 2 - 0.3, 0, -a] });
    body.push(fill(barrel, shadeRgb(c[0], 0.7)));
  }
  const ring = torus(0.75, 0.07, 5, 12);
  xform(ring, { pos: [0, -0.5, 0], rot: [Math.PI / 2, 0, 0] });
  glow.push(fill(ring, c[2]));
  engines.push({ x: 0, y: -0.5, z: 0 });
  return { body: merge(body), glow: merge(glow), radius: 0.95, engines };
}

function carrierHull(c: [RGB, RGB, RGB]): Hull {
  const body: THREE.BufferGeometry[] = [];
  const glow: THREE.BufferGeometry[] = [];
  const engines: Hull['engines'] = [];
  const p3 = hullPaint(c[0], { y0: -1.4, y1: 1.2, belly: 0.34, deck: 1.18 });

  const spine = taper(1.3, 3.0, 1.8, 0.5, 0.6);
  body.push(paint(spine, p3));

  const prow = cone(0.45, 1.2, 6);
  xform(prow, { pos: [0, 1.9, 0] });
  body.push(fill(prow, shadeRgb(c[0], 1.15)));

  const wing: V2[] = [
    [0.2, 1.0],
    [2.2, 0.1],
    [2.35, -1.0],
    [0.3, -1.2],
  ];
  const w = extrude(wing, 0.5);
  body.push(paint(w, p3), paint(mirrorX(w), p3));

  // Launch bay strip.
  for (const sx of [-0.7, 0.7]) {
    const bay = box(0.3, 1.4, 0.16);
    xform(bay, { pos: [sx, 0.0, 0.92] });
    glow.push(fill(bay, c[2]));
  }

  const bridge = box(0.7, 0.4, 0.6);
  xform(bridge, { pos: [0, 0.85, 0.55] });
  glow.push(fill(bridge, c[2]));

  for (const sx of [-0.7, 0.7]) {
    const ring = torus(0.3, 0.08, 5, 10);
    xform(ring, { pos: [sx, -1.45, 0], rot: [Math.PI / 2, 0, 0] });
    glow.push(fill(ring, c[2]));
    engines.push({ x: sx, y: -1.45, z: 0 });
  }
  body.push(
    ...greeble({ count: 6, region: { x: [-1.0, 1.0], y: [-1.1, 1.0], z: [0.7, 1.0] }, size: [0.3, 0.25, 0.2], color: c[1], seed: 33 }),
  );
  return { body: merge(body), glow: merge(glow), radius: 1.8, engines };
}

function subBossHull(c: [RGB, RGB, RGB]): Hull {
  const body: THREE.BufferGeometry[] = [];
  const glow: THREE.BufferGeometry[] = [];
  const engines: Hull['engines'] = [];
  const p3 = hullPaint(c[0], { y0: -1.2, y1: 1.1, belly: 0.36, deck: 1.22 });

  const hull = taper(0.9, 2.2, 1.2, 0.3, 0.5);
  body.push(paint(hull, p3));

  // Twin forward fangs — the "Wolfen dart" read.
  for (const sx of [-0.5, 0.5]) {
    const fang = cone(0.24, 1.5, 6);
    xform(fang, { pos: [sx, 1.5, 0.1], rot: [Math.PI / 2.4, 0, 0] });
    body.push(fill(fang, shadeRgb(c[0], 1.1)));
  }

  const wing: V2[] = [
    [0.1, 0.6],
    [1.55, -0.3],
    [1.5, -0.85],
    [0.2, -0.8],
  ];
  const w = extrude(wing, 0.2);
  body.push(paint(w, p3), paint(mirrorX(w), p3));

  const core = sphere(0.34, 10);
  xform(core, { pos: [0, 0.0, 0.65] });
  glow.push(fill(core, c[2]));

  for (const sx of [-0.4, 0.4]) {
    const ring = torus(0.22, 0.07, 5, 10);
    xform(ring, { pos: [sx, -1.1, 0], rot: [Math.PI / 2, 0, 0] });
    glow.push(fill(ring, c[2]));
    engines.push({ x: sx, y: -1.1, z: 0 });
  }
  return { body: merge(body), glow: merge(glow), radius: 1.6, engines };
}

function mineAsteroidHull(c: [RGB, RGB, RGB]): Hull {
  // A lumpy rock with an embedded mine core that "opens" as it descends.
  const geo = new THREE.IcosahedronGeometry(1, 1);
  const pos = geo.getAttribute('position');
  let s = 12345;
  const rnd = () => {
    s = (s * 1103515245 + 12345) % 2147483648;
    return s / 2147483648;
  };
  for (let i = 0; i < pos.count; i++) {
    const k = 0.78 + rnd() * 0.44;
    pos.setXYZ(i, pos.getX(i) * k, pos.getY(i) * k, pos.getZ(i) * k);
  }
  geo.computeVertexNormals();
  const body: THREE.BufferGeometry[] = [
    paint(flat(geo), (p) => shadeRgb(c[0], 0.5 + 0.45 * (p.y * 0.4 + 0.6))),
  ];

  // Embedded struts.
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const strut = box(0.12, 0.5, 0.12);
    xform(strut, { pos: [Math.cos(a) * 0.78, Math.sin(a) * 0.78, 0], rot: [0, 0, a + Math.PI / 2] });
    body.push(fill(strut, c[1]));
  }

  const glow: THREE.BufferGeometry[] = [];
  const core = sphere(0.34, 10);
  glow.push(fill(core, c[2]));

  return { body: merge(body), glow: merge(glow), radius: 1.1, engines: [] };
}

function flat(g: THREE.BufferGeometry): THREE.BufferGeometry {
  return g.index ? g.toNonIndexed() : g;
}

const enemyBuilders: Record<EnemyKind, (c: [RGB, RGB, RGB]) => Hull> = {
  scout: scoutHull,
  cruiser: cruiserHull,
  heavy: heavyHull,
  kamikaze: kamikazeHull,
  drone: droneHull,
  sniper: sniperHull,
  turret: turretHull,
  carrier: carrierHull,
  sub_boss: subBossHull,
  mine_asteroid: mineAsteroidHull,
};

const enemyCache = new Map<string, Hull>();

export function getEnemyHull(kind: EnemyKind, colors: [RGB, RGB, RGB]): Hull {
  const key = `${kind}|${colors[0]}|${colors[1]}|${colors[2]}`;
  let h = enemyCache.get(key);
  if (!h) {
    h = enemyBuilders[kind](colors);
    enemyCache.set(key, h);
  }
  return h;
}

// ===========================================================================
// BOSSES
// ===========================================================================

/** GOLIATH — broad armored siege engine, the "wall" boss. */
function goliathHull(c: [RGB, RGB, RGB]): Hull {
  const body: THREE.BufferGeometry[] = [];
  const glow: THREE.BufferGeometry[] = [];
  const engines: Hull['engines'] = [];
  const p3 = hullPaint(c[0], { y0: -1.6, y1: 1.4, belly: 0.34, deck: 1.2 });

  const hull = taper(3.0, 2.4, 2.0, 0.72, 0.7);
  body.push(paint(hull, p3));

  // Layered armor plates.
  for (let i = 0; i < 3; i++) {
    const plate = box(2.4 - i * 0.5, 0.22, 1.9 - i * 0.4);
    xform(plate, { pos: [0, 0.9 - i * 0.55, 0.05], rot: [0, 0, (i - 1) * 0.06] });
    body.push(fill(plate, shadeRgb(c[1], 1.0 - i * 0.12)));
  }

  // Prow ram.
  const prow = taper(2.2, 1.1, 1.6, 0.3, 0.4);
  xform(prow, { pos: [0, 1.75, 0] });
  body.push(fill(prow, shadeRgb(c[0], 1.1)));

  // Pillar cannons.
  for (const sx of [-1.7, 1.7]) {
    const mount = box(0.7, 0.7, 0.7);
    xform(mount, { pos: [sx, 0.3, 0.1] });
    body.push(fill(mount, c[1]));
    const barrel = cyl(0.16, 0.2, 1.7, 8);
    xform(barrel, { pos: [sx, 0.9, 1.0], rot: [Math.PI / 2, 0, 0] });
    body.push(fill(barrel, shadeRgb(c[0], 0.75)));
    const muzzle = torus(0.2, 0.06, 5, 10);
    xform(muzzle, { pos: [sx, 0.9, 1.82], rot: [0, 0, 0] });
    glow.push(fill(muzzle, c[2]));
  }

  // Command eye.
  const eye = sphere(0.5, 12);
  xform(eye, { pos: [0, 0.15, 1.05] });
  glow.push(fill(eye, c[2]));

  for (const sx of [-1.0, 1.0]) {
    const ring = torus(0.45, 0.12, 6, 12);
    xform(ring, { pos: [sx, -1.25, 0], rot: [Math.PI / 2, 0, 0] });
    glow.push(fill(ring, c[2]));
    engines.push({ x: sx, y: -1.25, z: 0 });
  }
  body.push(
    ...greeble({ count: 8, region: { x: [-1.4, 1.4], y: [-1.2, 1.2], z: [0.85, 1.15] }, size: [0.4, 0.3, 0.25], color: c[1], seed: 101 }),
  );
  return { body: merge(body), glow: merge(glow), radius: 2.1, engines };
}

/** HYDRA — three-headed siege wyrm. Heads are separate, animated meshes. */
function hydraHull(c: [RGB, RGB, RGB]): Hull {
  const body: THREE.BufferGeometry[] = [];
  const glow: THREE.BufferGeometry[] = [];
  const engines: Hull['engines'] = [];

  // Segmented body.
  for (let i = 0; i < 5; i++) {
    const t = i / 4;
    const r = 1.25 * (1 - t * 0.45);
    const seg = cyl(r * 0.95, r, 0.75, 10);
    xform(seg, { pos: [0, 0.9 - i * 0.72, -0.05 * i], rot: [0, 0, 0] });
    body.push(paint(seg, (p) => shadeRgb(c[0], 0.45 + 0.5 * (p.y + 1.2))));
  }

  // Coiling neck stubs.
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + Math.PI / 6;
    const nx = Math.cos(a) * 0.85;
    const nz = Math.sin(a) * 0.55 + 0.2;
    const neck = cyl(0.26, 0.4, 1.1, 8);
    xform(neck, { pos: [nx * 0.6, 1.1, nz * 0.5], rot: [-0.5, 0, -nx * 0.4] });
    body.push(fill(neck, c[1]));
  }

  // Dorsal spines.
  for (let i = 0; i < 6; i++) {
    const sp = cone(0.18, 0.75, 4);
    xform(sp, { pos: [0, 0.9 - i * 0.62, -0.7 - i * 0.03], rot: [-Math.PI / 2.6, 0, 0] });
    body.push(fill(sp, shadeRgb(c[1], 1.2)));
  }

  // Underbelly furnace.
  const furnace = sphere(0.6, 12);
  xform(furnace, { pos: [0, -0.4, 0.7] });
  glow.push(fill(furnace, c[2]));

  for (const sx of [-0.7, 0.7]) {
    const ring = torus(0.36, 0.1, 6, 12);
    xform(ring, { pos: [sx, -1.85, 0], rot: [Math.PI / 2, 0, 0] });
    glow.push(fill(ring, c[2]));
    engines.push({ x: sx, y: -1.85, z: 0 });
  }
  return { body: merge(body), glow: merge(glow), radius: 2.3, engines };
}

/** HYDRA's three heads — returned separately so the boss can animate them. */
export function hydraHeads(c: [RGB, RGB, RGB]): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  const parts: THREE.BufferGeometry[] = [];
  const glowParts: THREE.BufferGeometry[] = [];
  for (const sx of [-0.85, 0, 0.85]) {
    const skull = taper(0.42, 0.8, 0.5, 0.2, 0.3);
    xform(skull, { pos: [0, 0.25, 0] });
    parts.push(paint(skull, hullPaint(c[0], { y0: -0.4, y1: 0.5, belly: 0.45, deck: 1.2 })));

    const jaw = taper(0.36, 0.4, 0.42, 0.15, 0.25);
    xform(jaw, { pos: [0, -0.1, 0.16] });
    parts.push(fill(jaw, c[1]));

    for (const ex of [-0.18, 0.18]) {
      const eye = sphere(0.1, 8);
      xform(eye, { pos: [ex, 0.32, 0.28] });
      glowParts.push(fill(eye, c[2]));
    }
    const merged = merge(parts.splice(0, parts.length));
    xform(merged, { pos: [sx, 1.2, 0.3] });
    out.push(merged);
  }
  if (glowParts.length) {
    const g = merge(glowParts);
    g.userData.heads = true;
  }
  return out;
}

/** PHANTOM — cloaked strike frigate; faceted and mostly dark. */
function phantomHull(c: [RGB, RGB, RGB]): Hull {
  const body: THREE.BufferGeometry[] = [];
  const glow: THREE.BufferGeometry[] = [];
  const engines: Hull['engines'] = [];

  const hull = octa(1.7, 0);
  xform(hull, { pos: [0, 0, 0], scale: [1.0, 1.45, 0.62] });
  body.push(paint(hull, (p) => shadeRgb(c[0], 0.3 + 0.4 * (p.y * 0.4 + 0.5))));

  const blade: V2[] = [
    [0.0, 1.1],
    [2.1, -0.4],
    [1.5, -1.2],
    [0.0, -0.9],
  ];
  const b = extrude(blade, 0.16);
  body.push(fill(b, shadeRgb(c[1], 0.75)), fill(mirrorX(b), shadeRgb(c[1], 0.75)));

  // Cloak edge — emissive rim along the wing leading edge.
  const edge: V2[] = [
    [0.0, 1.12],
    [2.05, -0.38],
    [1.8, -0.62],
    [0.0, 0.85],
  ];
  const e = extrude(edge, 0.18);
  glow.push(fill(e, c[2]));
  body.push(fill(mirrorX(e), c[2]));

  const eye = sphere(0.45, 12);
  xform(eye, { pos: [0, 0.25, 0.75] });
  glow.push(fill(eye, c[2]));

  for (const sx of [-0.55, 0.55]) {
    const ring = torus(0.3, 0.08, 5, 12);
    xform(ring, { pos: [sx, -1.35, 0], rot: [Math.PI / 2, 0, 0] });
    glow.push(fill(ring, c[2]));
    engines.push({ x: sx, y: -1.35, z: 0 });
  }
  return { body: merge(body), glow: merge(glow), radius: 2.3, engines };
}

/** NEMESIS — the final boss: a wide golden dreadnought. */
function nemesisHull(c: [RGB, RGB, RGB]): Hull {
  const body: THREE.BufferGeometry[] = [];
  const glow: THREE.BufferGeometry[] = [];
  const engines: Hull['engines'] = [];
  const p3 = hullPaint(c[0], { y0: -1.8, y1: 1.6, belly: 0.32, deck: 1.22 });

  const hull = taper(3.4, 2.6, 2.4, 0.8, 0.75);
  body.push(paint(hull, p3));

  // Grand wings.
  const wing: V2[] = [
    [0.3, 1.4],
    [3.2, 0.1],
    [3.4, -1.3],
    [0.4, -1.5],
  ];
  const w = extrude(wing, 0.55);
  body.push(paint(w, p3), paint(mirrorX(w), p3));

  // Central spine tower.
  const tower = taper(1.0, 1.6, 0.9, 0.4, 0.5);
  xform(tower, { pos: [0, 1.4, 0] });
  body.push(fill(tower, c[1]));

  const crown = octa(0.6, 0);
  xform(crown, { pos: [0, 2.35, 0] });
  glow.push(fill(crown, c[2]));

  // Quad cannon batteries.
  for (const sx of [-1.5, -0.75, 0.75, 1.5]) {
    const barrel = cyl(0.13, 0.16, 1.4, 8);
    xform(barrel, { pos: [sx, 0.5, 1.15], rot: [Math.PI / 2, 0, 0] });
    body.push(fill(barrel, shadeRgb(c[0], 0.72)));
    const muzzle = torus(0.17, 0.05, 5, 8);
    xform(muzzle, { pos: [sx, 0.5, 1.85] });
    glow.push(fill(muzzle, c[2]));
  }

  // Golden eye.
  const eye = sphere(0.55, 12);
  xform(eye, { pos: [0, 0.0, 1.15] });
  glow.push(fill(eye, [255, 255, 220]));

  for (const sx of [-1.2, 1.2]) {
    const ring = torus(0.5, 0.14, 6, 14);
    xform(ring, { pos: [sx, -1.35, 0], rot: [Math.PI / 2, 0, 0] });
    glow.push(fill(ring, c[2]));
    engines.push({ x: sx, y: -1.35, z: 0 });
  }
  body.push(
    ...greeble({ count: 12, region: { x: [-2.0, 2.0], y: [-1.4, 1.4], z: [0.95, 1.3] }, size: [0.4, 0.32, 0.26], color: c[1], seed: 999 }),
  );
  return { body: merge(body), glow: merge(glow), radius: 3.2, engines };
}

const bossBuilders: Record<string, (c: [RGB, RGB, RGB]) => Hull> = {
  GOLIATH: goliathHull,
  HYDRA: hydraHull,
  PHANTOM: phantomHull,
  NEMESIS: nemesisHull,
};

const bossCache = new Map<string, Hull>();

export function getBossHull(id: string, colors: [RGB, RGB, RGB]): Hull {
  const key = `${id}|${colors[0]}|${colors[1]}|${colors[2]}`;
  let h = bossCache.get(key);
  if (!h) {
    const build = bossBuilders[id] ?? goliathHull;
    h = build(colors);
    bossCache.set(key, h);
  }
  return h;
}

// ===========================================================================
// POWERUPS
// ===========================================================================

/** Faceted powerup pod; the color is applied by the caller. */
export function powerupHull(color: RGB): THREE.BufferGeometry {
  const g = octa(0.55, 0);
  xform(g, { pos: [0, 0, 0], scale: [1, 1.25, 1] });
  return paint(flat(g), (p) => shadeRgb(color, 0.65 + 0.5 * (p.y * 0.4 + 0.5)));
}

/** Expanding ring used for shockwaves. */
export function ringGeometry(inner: number, outer: number, seg = 48): THREE.BufferGeometry {
  const g = new THREE.RingGeometry(inner, outer, seg, 1);
  g.computeVertexNormals();
  return g;
}

export { EMPTY as EMPTY_GEOMETRY };
export { P as HULL_PALETTE };
