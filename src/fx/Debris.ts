/**
 * VOID HUNTER 3D — tumbling debris.
 *
 * When a ship dies it must come apart into *pieces*, not just particles. This
 * is an InstancedMesh pool of low-poly shards with real rigid-body-ish motion
 * (linear velocity, angular velocity, gravity, drag) and a per-instance color
 * inherited from the hull that broke.
 *
 * One draw call for up to 240 shards. Outlines are deliberately omitted here —
 * at shard scale they alias badly — the dark baked vertex edge plus the toon rim
 * reads better and is free.
 */
import * as THREE from 'three';
import { makeToonMaterial, type ToonMaterial } from '../render/materials/ToonMaterial';
import type { RGB } from '../core/palette';

let shardGeo: THREE.BufferGeometry | null = null;

/**
 * One irregular shard prototype. Shape variety comes from per-instance
 * non-uniform scale and rotation rather than multiple prototypes — a single
 * InstancedMesh can only pick one geometry per draw, so extra prototypes would
 * mean extra draw calls that each redraw every instance.
 */
function buildShard(): THREE.BufferGeometry {
  if (shardGeo) return shardGeo;
  const rnd = (() => {
    let s = 987654321;
    return () => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
  })();

  // PolyhedronGeometry is already non-indexed; calling toNonIndexed() on it
  // would make three.js log a warning.
  const g = new THREE.TetrahedronGeometry(0.5, 0);
  const pos = g.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const k = 0.7 + rnd() * 0.8;
    pos.setXYZ(i, pos.getX(i) * k, pos.getY(i) * k * 0.72, pos.getZ(i) * k);
  }
  g.computeVertexNormals();

  // Bake a dark underside and a bright leading facet into vertex color so the
  // shards read as broken plate even without an outline pass.
  const colors = new Float32Array(pos.count * 3);
  const nrm = g.getAttribute('normal');
  for (let i = 0; i < pos.count; i++) {
    const k = 0.42 + 0.58 * Math.max(0, nrm.getY(i) * 0.5 + 0.5);
    colors[i * 3] = k;
    colors[i * 3 + 1] = k;
    colors[i * 3 + 2] = k;
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 2);

  shardGeo = g;
  return g;
}

interface Shard {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  rz: number;
  ax: number;
  ay: number;
  az: number;
  life: number;
  maxLife: number;
  scale: number;
  /** Per-axis scale multipliers — the source of silhouette variety. */
  sx: number;
  sy: number;
  sz: number;
}

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _c = new THREE.Color();

export class DebrisField {
  readonly group = new THREE.Group();
  readonly capacity: number;
  private mesh: THREE.InstancedMesh;
  private material: ToonMaterial;
  private shards: Shard[] = [];
  private cursor = 0;

  constructor(capacity = 240, accent: RGB = [80, 200, 255]) {
    this.capacity = capacity;
    this.group.name = 'debris';
    this.group.frustumCulled = false;

    const merged = buildShard();
    this.material = makeToonMaterial({
      accent,
      bands: 2,
      rimStrength: 1.1,
      rimPower: 2.0,
      specStrength: 0.35,
      grain: 0.2,
      ambient: 0.25,
    });

    this.mesh = new THREE.InstancedMesh(merged, this.material, capacity);
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    const white = new THREE.Color(1, 1, 1);
    for (let i = 0; i < capacity; i++) this.mesh.setColorAt(i, white);
    if (this.mesh.instanceColor) this.mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
    this.group.add(this.mesh);

    for (let i = 0; i < capacity; i++) {
      this.shards.push({
        active: false,
        x: 0, y: 0, z: 0,
        vx: 0, vy: 0, vz: 0,
        rx: 0, ry: 0, rz: 0,
        ax: 0, ay: 0, az: 0,
        life: 0, maxLife: 1,
        scale: 1, sx: 1, sy: 1, sz: 1,
      });
      _m.makeScale(0, 0, 0);
      this.mesh.setMatrixAt(i, _m);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  get aliveCount(): number {
    let n = 0;
    for (const s of this.shards) if (s.active) n++;
    return n;
  }

  /** Spawn `count` shards from a point, inheriting a hull color. */
  burst(
    x: number, y: number, z: number,
    count: number,
    opts: {
      color?: THREE.ColorRepresentation;
      speed?: number;
      scale?: number;
      life?: number;
      spread?: number;
      inheritVelocity?: { x: number; y: number };
    } = {},
  ): void {
    const speed = opts.speed ?? 6;
    const scale = opts.scale ?? 0.34;
    const life = opts.life ?? 1.6;
    const spread = opts.spread ?? 1;
    _c.set(opts.color ?? 0xffffff);

    for (let k = 0; k < count; k++) {
      const i = this.cursor;
      this.cursor = (this.cursor + 1) % this.capacity;
      const s = this.shards[i];

      const a = Math.random() * Math.PI * 2;
      const zz = Math.random() * 2 - 1;
      const rr = Math.sqrt(Math.max(0, 1 - zz * zz));
      const sp = speed * (0.35 + Math.random() * 0.9);

      s.active = true;
      s.x = x + (Math.random() - 0.5) * 0.3;
      s.y = y + (Math.random() - 0.5) * 0.3;
      s.z = z + zz * 0.2;
      s.vx = Math.cos(a) * rr * sp + (opts.inheritVelocity?.x ?? 0);
      s.vy = Math.sin(a) * rr * sp + (opts.inheritVelocity?.y ?? 0);
      s.vz = zz * sp * spread;
      s.rx = Math.random() * Math.PI * 2;
      s.ry = Math.random() * Math.PI * 2;
      s.rz = Math.random() * Math.PI * 2;
      s.ax = (Math.random() - 0.5) * 14;
      s.ay = (Math.random() - 0.5) * 14;
      s.az = (Math.random() - 0.5) * 14;
      s.maxLife = life * (0.6 + Math.random() * 0.8);
      s.life = s.maxLife;
      s.scale = scale * (0.55 + Math.random() * 0.9);
      s.sx = 0.45 + Math.random() * 1.25;
      s.sy = 0.35 + Math.random() * 0.8;
      s.sz = 0.5 + Math.random() * 1.1;

      // Slight per-shard tint variation so the pile isn't monochrome.
      const v = 0.78 + Math.random() * 0.44;
      _c.multiplyScalar(v);
      this.mesh.setColorAt(i, _c);
      _c.multiplyScalar(1 / v);
    }
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  update(dt: number, t: number): void {
    this.material.uniforms.uTime.value = t;

    const drag = Math.pow(0.35, dt);
    let any = false;

    for (let i = 0; i < this.shards.length; i++) {
      const s = this.shards[i];
      if (!s.active) continue;
      any = true;

      s.life -= dt;
      if (s.life <= 0) {
        s.active = false;
        _m.makeScale(0, 0, 0);
        this.mesh.setMatrixAt(i, _m);
        continue;
      }

      s.vx *= drag;
      s.vy *= drag;
      s.vz *= drag;
      s.vy -= 11 * dt; // gravity
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.z += s.vz * dt;
      s.rx += s.ax * dt;
      s.ry += s.ay * dt;
      s.rz += s.az * dt;

      // Shrink out over the last third of life.
      const u = s.life / s.maxLife;
      const k = u < 0.34 ? u / 0.34 : 1;

      _p.set(s.x, s.y, s.z);
      _e.set(s.rx, s.ry, s.rz);
      _q.setFromEuler(_e);
      _s.set(s.scale * k * s.sx, s.scale * k * s.sy, s.scale * k * s.sz);
      _m.compose(_p, _q, _s);
      this.mesh.setMatrixAt(i, _m);
    }

    if (any) this.mesh.instanceMatrix.needsUpdate = true;
  }

  clear(): void {
    for (let i = 0; i < this.shards.length; i++) {
      this.shards[i].active = false;
      _m.makeScale(0, 0, 0);
      this.mesh.setMatrixAt(i, _m);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}
