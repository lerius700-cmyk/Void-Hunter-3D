/**
 * VOID HUNTER 3D — Tron light trail.
 *
 * The pygame build (BLOQUE 58.11) already had this: when the player
 * PROPULSIONs, the ship drags a glowing chain of cyan wall segments behind it
 * that damages anything it touches. In 3D it becomes a proper ribbon — a
 * triangle strip extruded along the recorded path, with energy bands that flow
 * *away* from the ship so the trail reads as a live circuit rather than a
 * static decal.
 */
import * as THREE from 'three';
import { TRON_TRAIL_MAX_POINTS } from '../core/settings';

const TRAIL_VERT = /* glsl */ `
precision highp float;

attribute float aAge;     // 0 = newest, 1 = oldest
attribute float aSide;    // -1 = left edge, +1 = right edge
attribute float aFlow;    // arc length along the ribbon

uniform float uTime;

varying float vAge;
varying float vSide;
varying float vFlow;

void main() {
  vAge = aAge;
  vSide = aSide;
  vFlow = aFlow;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const TRAIL_FRAG = /* glsl */ `
precision highp float;

uniform vec3  uColor;
uniform vec3  uHot;
uniform float uTime;
uniform float uOpacity;
uniform float uActive;

varying float vAge;
varying float vSide;
varying float vFlow;

void main() {
  // Soft edges across the ribbon width.
  float edge = 1.0 - abs(vSide);
  float body = pow(max(edge, 0.0), 0.75);

  // Hot white core down the middle.
  float core = pow(max(1.0 - abs(vSide) * 2.6, 0.0), 2.0);

  // Energy pulses travelling away from the ship.
  float band = sin(vFlow * 2.6 - uTime * 9.0) * 0.5 + 0.5;
  band = pow(band, 3.0);

  // Fade with age, with a sharper tail.
  float ageFade = pow(1.0 - vAge, 1.6);

  float a = (body * 0.75 + core * 0.6 + band * 0.5) * ageFade * uOpacity * uActive;
  if (a < 0.005) discard;

  vec3 col = mix(uColor, uHot, core * 0.8 + band * 0.25);
  gl_FragColor = vec4(col * a, a);
  #include <colorspace_fragment>
}
`;

interface TrailPoint {
  x: number;
  y: number;
  z: number;
  age: number;
  alive: boolean;
}

export class TronTrail {
  readonly mesh: THREE.Mesh;
  private material: THREE.ShaderMaterial;
  private geometry: THREE.BufferGeometry;
  private points: TrailPoint[] = [];
  private head = 0;
  private maxAge: number;
  private accum = 0;
  private spawnInterval: number;
  private thickness: number;
  private lastX = 0;
  private lastY = 0;
  private primed = false;

  private pos: THREE.BufferAttribute;
  private age: THREE.BufferAttribute;
  private side: THREE.BufferAttribute;
  private flow: THREE.BufferAttribute;

  /** Set to 0 to fade the whole trail out (used on pause / death). */
  activity = 1;

  constructor(opts: {
    maxAge?: number;
    spawnInterval?: number;
    thickness?: number;
    color?: THREE.ColorRepresentation;
    hot?: THREE.ColorRepresentation;
    maxPoints?: number;
  } = {}) {
    const N = opts.maxPoints ?? TRON_TRAIL_MAX_POINTS;
    this.maxAge = opts.maxAge ?? 2.5;
    this.spawnInterval = opts.spawnInterval ?? 0.018;
    this.thickness = opts.thickness ?? 0.16;

    const verts = N * 2;
    this.pos = new THREE.BufferAttribute(new Float32Array(verts * 3), 3);
    this.age = new THREE.BufferAttribute(new Float32Array(verts), 1);
    this.side = new THREE.BufferAttribute(new Float32Array(verts), 1);
    this.flow = new THREE.BufferAttribute(new Float32Array(verts), 1);
    for (let i = 0; i < N; i++) {
      this.side.array[i * 2] = -1;
      this.side.array[i * 2 + 1] = 1;
    }

    // Triangle strip indices.
    const idx = new Uint16Array((N - 1) * 6);
    for (let i = 0; i < N - 1; i++) {
      const a = i * 2;
      idx[i * 6 + 0] = a;
      idx[i * 6 + 1] = a + 1;
      idx[i * 6 + 2] = a + 2;
      idx[i * 6 + 3] = a + 1;
      idx[i * 6 + 4] = a + 3;
      idx[i * 6 + 5] = a + 2;
    }

    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute('position', this.pos);
    this.geometry.setAttribute('aAge', this.age);
    this.geometry.setAttribute('aSide', this.side);
    this.geometry.setAttribute('aFlow', this.flow);
    this.geometry.setIndex(new THREE.BufferAttribute(idx, 1));
    this.geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);

    this.material = new THREE.ShaderMaterial({
      vertexShader: TRAIL_VERT,
      fragmentShader: TRAIL_FRAG,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: {
        uTime: { value: 0 },
        uColor: { value: new THREE.Color(opts.color ?? 0x28c8ff) },
        uHot: { value: new THREE.Color(opts.hot ?? 0xffffff) },
        uOpacity: { value: 1 },
        uActive: { value: 1 },
      },
    });

    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 15;
    this.mesh.name = 'tron-trail';

    for (let i = 0; i < N; i++) {
      this.points.push({ x: 0, y: 0, z: 0, age: 0, alive: false });
    }
  }

  /**
   * Feed a world position. The point is only recorded if it has moved far
   * enough from the last one, which keeps vertex count low on slow movement.
   */
  push(x: number, y: number, z: number, dt: number, force = false): void {
    this.accum += dt;
    if (this.accum < this.spawnInterval && !force) return;
    this.accum = 0;

    if (this.primed && !force) {
      const dx = x - this.lastX;
      const dy = y - this.lastY;
      if (dx * dx + dy * dy < 0.0009) return; // < ~0.03 units
    }
    this.primed = true;
    this.lastX = x;
    this.lastY = y;

    const p = this.points[this.head];
    this.head = (this.head + 1) % this.points.length;
    p.x = x;
    p.y = y;
    p.z = z;
    p.age = 0;
    p.alive = true;
  }

  update(dt: number, t: number): void {
    this.material.uniforms.uTime.value = t;
    this.material.uniforms.uActive.value = this.activity;

    // Age out.
    let live = 0;
    for (const p of this.points) {
      if (!p.alive) continue;
      p.age += dt;
      if (p.age >= this.maxAge) p.alive = false;
      else live++;
    }

    if (live < 2) {
      this.mesh.visible = false;
      return;
    }
    this.mesh.visible = this.activity > 0.01;

    // Rebuild the strip from the live points, newest first.
    const posArr = this.pos.array as Float32Array;
    const ageArr = this.age.array as Float32Array;
    const flowArr = this.flow.array as Float32Array;

    let w = 0;
    let flow = 0;
    let prevX = 0;
    let prevY = 0;
    let havePrev = false;

    for (let k = 1; k <= this.points.length; k++) {
      const p = this.points[(this.head - k + this.points.length * 2) % this.points.length];
      if (!p.alive) continue;

      // prevX/prevY still holds the *previous* (newer) point here — read them
      // before overwriting, otherwise the tangent is always zero.
      if (havePrev) {
        const ddx = p.x - prevX;
        const ddy = p.y - prevY;
        flow += Math.hypot(ddx, ddy);

        // Perpendicular in the XY plane, normalized.
        const nx = -ddy;
        const ny = ddx;
        const len = Math.hypot(nx, ny) || 1;
        const ox = (nx / len) * this.thickness;
        const oy = (ny / len) * this.thickness;

        const a01 = p.age / this.maxAge;

        const i0 = w * 2;
        posArr[i0 * 3] = p.x - ox;
        posArr[i0 * 3 + 1] = p.y - oy;
        posArr[i0 * 3 + 2] = p.z;
        ageArr[i0] = a01;
        flowArr[i0] = flow;

        const i1 = i0 + 1;
        posArr[i1 * 3] = p.x + ox;
        posArr[i1 * 3 + 1] = p.y + oy;
        posArr[i1 * 3 + 2] = p.z;
        ageArr[i1] = a01;
        flowArr[i1] = flow;

        w++;
      }

      prevX = p.x;
      prevY = p.y;
      havePrev = true;

      if (w >= this.points.length) break;
    }

    // Park unused vertices at the origin with full age. age = 1 drives the
    // fragment alpha to zero, so they are discarded without touching the
    // rasterizer state for any visible pixel.
    for (; w < this.points.length; w++) {
      const i0 = w * 2;
      for (let c = 0; c < 3; c++) {
        posArr[i0 * 3 + c] = 0;
        posArr[(i0 + 1) * 3 + c] = 0;
      }
      ageArr[i0] = 1;
      ageArr[i0 + 1] = 1;
      flowArr[i0] = 0;
      flowArr[i0 + 1] = 0;
    }

    this.pos.needsUpdate = true;
    this.age.needsUpdate = true;
    this.flow.needsUpdate = true;
  }

  clear(): void {
    for (const p of this.points) p.alive = false;
    this.primed = false;
    this.mesh.visible = false;
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}
