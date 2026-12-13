/**
 * VOID HUNTER 3D — field renderer.
 *
 * The adapter between the simulation and the scene graph. It owns every
 * EntityView and keeps them in lockstep with the simulation's pooled data —
 * it never decides anything about gameplay.
 *
 * Bullets are the one place we skip EntityView: there can be 700 of them, so
 * they go through two InstancedMeshes (friendly / hostile) instead of 700 draw
 * calls.
 */
import * as THREE from 'three';
import { EntityView } from './EntityView';
import { Crosshair } from './Crosshair';
import { getBossHull, getEnemyHull, getPlayerHull, powerupHull, type Hull, type PlayerChassis } from './geometry/Hulls';
import { fill, octa, sphere, torus, xform, merge, type RGB } from './geometry/Build';
import { getTheme, type ThemeName } from '../core/palette';
import { Z, LASER_MAX_RANGE, PLAYER_DEATH_DURATION_S, PLAYER_BANK_LEAN_MIN, ENTITY_SCALE } from '../core/settings';
import type { Bullet, Enemy, Powerup, World } from '../sim/World';
import type { BossId } from '../sim/types';

// ---------------------------------------------------------------------------
// Bullet geometry
// ---------------------------------------------------------------------------

function playerBoltGeometry(): THREE.BufferGeometry {
  // A substantial streak: a stretched octahedron pointing along +Y, wide
  // enough to read as a solid laser line and long enough to sell the speed.
  // Sized so the bloom softens the edges into a hot-blue streak rather than
  // turning it into a blob: the 0.75 unit width (~15 px) is well above the
  // bloom's softening radius, so the streak stays readable end-to-end.
  //
  // Sizing note: the playfield is 20x30 world units, so one unit is roughly
  // 19.5 px on a 506x900 canvas at CAMERA_DISTANCE = 60. This streak reads
  // as ~3 px × 70 px on screen, with the bloom widening the soft halo to
  // ~6 px around it.
  const g = octa(0.15, 0);
  g.scale(0.75, 3.5, 0.75);
  return g;
}

function enemyBoltGeometry(): THREE.BufferGeometry {
  const core = sphere(0.12, 8);
  const ring = torus(0.18, 0.026, 4, 10);
  xform(ring, { rot: [Math.PI / 2, 0, 0] });
  return merge([fill(core, [255, 255, 255]), fill(ring, [220, 220, 255])]);
}

// Instanced bullet shader. `instanceMatrix` and `instanceColor` both come
// from three.js's ShaderMaterial vertex prefix — redeclaring them is a GLSL
// error — so only the varyings are ours.
const BULLET_VERT = /* glsl */ `
precision highp float;
varying vec3 vColor;
varying vec3 vN;
void main() {
  #ifdef USE_INSTANCING_COLOR
    vColor = instanceColor;
  #else
    vColor = vec3(1.0);
  #endif
  vec4 mv = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
  vN = normalize(normalMatrix * mat3(instanceMatrix) * normal);
  gl_Position = projectionMatrix * mv;
}
`;

const BULLET_FRAG = /* glsl */ `
precision highp float;
varying vec3 vColor;
varying vec3 vN;
uniform float uIntensity;
void main() {
  // Fake a view vector at the origin — good enough for a glowing bolt and
  // avoids a per-vertex varying for a mesh that is only a few pixels across.
  float facing = abs(vN.z);
  float core = pow(facing, 0.6);
  // Keep the bolt in its own hue: pushing to pure white is what makes a
  // screenful of fireflies bloom into a white sheet.
  vec3 col = mix(vColor, vec3(1.0), core * 0.42);
  float a = uIntensity * (0.40 + core * 0.48);
  gl_FragColor = vec4(col * a, a);
  #include <colorspace_fragment>
}
`;

function makeBulletMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: BULLET_VERT,
    fragmentShader: BULLET_FRAG,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { uIntensity: { value: 0.82 } },
  });
}

// ---------------------------------------------------------------------------
// Laser beam
// ---------------------------------------------------------------------------

const LASER_FRAG = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform vec3 uColor;
uniform vec3 uCore;
uniform float uIntensity;
uniform float uTime;
void main() {
  // Soft across the width, hot down the middle, with travelling energy bands.
  float edge = 1.0 - abs(vUv.x - 0.5) * 2.0;
  float body = pow(max(edge, 0.0), 1.4);
  float core = pow(max(1.0 - abs(vUv.x - 0.5) * 7.0, 0.0), 2.0);
  float band = sin(vUv.y * 40.0 - uTime * 22.0) * 0.5 + 0.5;
  float a = (body * 0.7 + core * 0.8 + band * 0.16) * uIntensity;
  if (a < 0.006) discard;
  vec3 col = mix(uColor, uCore, core * 0.85);
  gl_FragColor = vec4(col * a, a);
  #include <colorspace_fragment>
}
`;

const LASER_VERT = /* glsl */ `
precision highp float;
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

function makeLaserMesh(color: THREE.ColorRepresentation): {
  mesh: THREE.Mesh;
  material: THREE.ShaderMaterial;
} {
  const geo = new THREE.PlaneGeometry(0.55, 1, 1, 1);
  geo.translate(0, 0.5, 0);
  const material = new THREE.ShaderMaterial({
    vertexShader: LASER_VERT,
    fragmentShader: LASER_FRAG,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uColor: { value: new THREE.Color(color) },
      uCore: { value: new THREE.Color(0xffffff) },
      uIntensity: { value: 0 },
      uTime: { value: 0 },
    },
  });
  const mesh = new THREE.Mesh(geo, material);
  mesh.visible = false;
  mesh.renderOrder = 16;
  mesh.frustumCulled = false;
  return { mesh, material };
}

// ---------------------------------------------------------------------------
// Field renderer
// ---------------------------------------------------------------------------

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _c = new THREE.Color();
const _box = new THREE.Box3();
/** Scratch Euler for the bullet spin — reused, never allocated per bullet. */
const _e = new THREE.Euler();

/**
 * How many collision radii a boss is allowed to span on its longest axis.
 * Shmup convention: the sprite is a little wider than the hurtbox, so shots
 * that look like they hit still count as hits. 2.6 keeps the silhouette
 * imposing without letting the boss swallow the whole playfield.
 */
const BOSS_VISUAL_SPAN = 2.9;

export class FieldRenderer {
  readonly group = new THREE.Group();

  readonly playerView: EntityView;
  bossView: EntityView | null = null;

  /** The spatial crosshair that replaces the OS cursor. */
  readonly crosshair: Crosshair;

  private enemyViews: (EntityView | null)[] = [];
  private enemyKey: string[] = [];
  private powerupViews: (EntityView | null)[] = [];
  private powerupKey: string[] = [];

  private playerBullets: THREE.InstancedMesh;
  private enemyBullets: THREE.InstancedMesh;
  private laser: { mesh: THREE.Mesh; material: THREE.ShaderMaterial };

  private theme: ThemeName = 'blue_void';
  private chassis: PlayerChassis = 'arwing';
  /** Per-boss visual correction, recomputed whenever the boss view is built. */
  private bossFit = 1;

  constructor(theme: ThemeName = 'blue_void', chassis: PlayerChassis = 'arwing') {
    this.group.name = 'field';
    this.theme = theme;
    this.chassis = chassis;

    // ---- Player.
    const ph = getPlayerHull(chassis);
    this.playerView = new EntityView({
      hull: ph,
      scale: ENTITY_SCALE,
      accent: [80, 200, 255],
      theme,
      panelLines: true,
      panelScale: 5,
      // The player is the largest thing on screen and the thing the player
      // stares at for the whole run, so it gets the relief. Both numbers were
      // tuned by A/B capture at 4x, not guessed:
      //   scale  — the hulls are ~3 object units across, so 1/3.2 put ~10 noise
      //     cells on a ~120 px ship and the detail read as grain that shimmered
      //     as it moved. 2.2 gives broad undulation instead.
      //   amount — 0.3 tilted the shading normal up to ~16 degrees, which is
      //     more than the width of a 3-band step, so the band edges broke into
      //     white speckle. 0.13 is ~7 degrees: enough to move a band edge
      //     organically, not enough to shred it.
      bump: 0.13,
      bumpScale: 2.2,
      bands: 3,
      rimStrength: 1.0,
      specStrength: 0.7,
      outline: { thickness: 0.005 },
    });
    this.group.add(this.playerView.root);

    // ---- Bullets.
    const pbMat = makeBulletMaterial();
    this.playerBullets = new THREE.InstancedMesh(playerBoltGeometry(), pbMat, 400);
    this.playerBullets.frustumCulled = false;
    this.playerBullets.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.playerBullets.renderOrder = 14;
    this.group.add(this.playerBullets);

    const ebMat = makeBulletMaterial();
    this.enemyBullets = new THREE.InstancedMesh(enemyBoltGeometry(), ebMat, 700);
    this.enemyBullets.frustumCulled = false;
    this.enemyBullets.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.enemyBullets.renderOrder = 14;
    this.group.add(this.enemyBullets);
    for (let i = 0; i < 700; i++) this.enemyBullets.setColorAt(i, _c.setRGB(1, 0.4, 0.4));
    if (this.enemyBullets.instanceColor) {
      this.enemyBullets.instanceColor.setUsage(THREE.DynamicDrawUsage);
      this.enemyBullets.instanceColor.needsUpdate = true;
    }

    // ---- Laser.
    this.laser = makeLaserMesh(0x2ad0ff);
    this.group.add(this.laser.mesh);

    // ---- Crosshair.
    this.crosshair = new Crosshair();
    this.group.add(this.crosshair.object);
  }

  setTheme(theme: ThemeName): void {
    this.theme = theme;
    const t = getTheme(theme);
    this.playerView.setTheme(theme);
    this.laser.material.uniforms.uColor.value.setRGB(
      t.accent[0] / 255, t.accent[1] / 255, t.accent[2] / 255,
    );
  }

  setChassis(chassis: PlayerChassis): void {
    if (chassis === this.chassis) return;
    this.chassis = chassis;
    const ph = getPlayerHull(chassis);
    this.playerView.body.geometry = ph.body;
    if (this.playerView.glow) this.playerView.glow.geometry = ph.glow;
    this.playerView.engines.length = 0;
    this.playerView.engines.push(...ph.engines);
  }

  // -------------------------------------------------------------------------
  // Player
  // -------------------------------------------------------------------------

  syncPlayer(world: World, dt: number, t: number): void {
    const p = world.player;
    const v = this.playerView;

    v.setVisible(!p.dead || p.deathT < PLAYER_DEATH_DURATION_S);
    v.setPosition(p.x, p.y, p.z);
    // `aimDeg` points the nose at the pointer; `bank` is a lean layered on top
    // of it. The lean fades out as the nose swings off vertical (aimY is the
    // vertical component of the aim) so strafing never yanks the nose away
    // from where the player is actually pointing.
    const lean = PLAYER_BANK_LEAN_MIN + (1 - PLAYER_BANK_LEAN_MIN) * Math.max(0, p.aimY);
    v.setRotationZ(THREE.MathUtils.degToRad(p.aimDeg) + THREE.MathUtils.degToRad(p.bank) * lean);
    v.setRotationX(THREE.MathUtils.degToRad(p.pitch));
    v.setSquash(p.squash);

    // Engine throb: brighter when thrusting, plus a heartbeat idle.
    const thrust = p.dashing ? 1.4 : p.boosting ? 1.1 : 0.45;
    v.setPulse(thrust);
    v.setEmissive(0.06 + thrust * 0.16);

    // Blink while invulnerable.
    if (p.invuln > 0) {
      v.setOpacity(0.35 + 0.65 * (Math.sin(t * 42) * 0.5 + 0.5));
    } else {
      v.setOpacity(1);
    }

    if (p.dead) v.startDissolve(0.7);
    v.update(dt, t);
  }

  // -------------------------------------------------------------------------
  // Enemies
  // -------------------------------------------------------------------------

  syncEnemies(world: World, dt: number, t: number): void {
    for (let i = 0; i < world.enemies.length; i++) {
      const e = world.enemies[i];
      let view = this.enemyViews[i];
      const key = e.active ? `${e.kind}|${e.cfg.colors[2].join(',')}` : '';

      if (key !== this.enemyKey[i]) {
        this.enemyKey[i] = key;
        if (view) {
          view.setVisible(false);
          this.group.remove(view.root);
          view.dispose();
          this.enemyViews[i] = null;
          view = null;
        }
        if (key) {
          view = this.makeEnemyView(e);
          this.enemyViews[i] = view;
          this.group.add(view.root);
        }
      }

      if (!view || !e.active) continue;
      view.setVisible(true);
      view.setPosition(e.x, e.y, e.z);
      view.setRotationZ(e.rotation);
      view.setScale(e.scale);

      if (e.flashT > 0) view.flash(0.1);
      view.setPulse(0.35 + Math.sin(t * 3 + i) * 0.15);

      // MINE_ASTEROID opens as it descends: the core brightens and grows.
      if (e.kind === 'mine_asteroid') {
        const open = Math.max(0, e.mineState);
        view.setEmissive(0.05 + open * 0.22);
        if (e.mineState === 3) {
          view.setScale(e.scale * (1 + Math.sin(t * 9) * 0.04));
        }
      }
      view.update(dt, t);
    }
  }

  private makeEnemyView(e: Enemy): EntityView {
    const hull = getEnemyHull(e.kind, e.cfg.colors);
    const flap = e.kind === 'scout' || e.kind === 'drone' ? 0.35 : e.kind === 'kamikaze' ? 0.5 : 0;
    return new EntityView({
      hull,
      accent: e.cfg.colors[2],
      theme: this.theme,
      bands: 3,
      rimStrength: 0.95,
      rimPower: 2.4,
      specStrength: 0.6,
      grain: 0.16,
      panelLines: e.kind === 'heavy' || e.kind === 'carrier' || e.kind === 'turret',
      panelScale: 7,
      flapAmp: flap,
      flapAxis: 0,
      outline: { thickness: 0.0045 },
    });
  }

  // -------------------------------------------------------------------------
  // Boss
  // -------------------------------------------------------------------------

  syncBoss(world: World, dt: number, t: number): void {
    const b = world.boss;
    if (!b.active) {
      if (this.bossView) this.bossView.setVisible(false);
      return;
    }

    const key = `${b.id}|${b.phase}`;
    if (!this.bossView || this.bossView.root.name !== key) {
      if (this.bossView) {
        this.group.remove(this.bossView.root);
        this.bossView.dispose();
      }
      const hull = getBossHull(b.id, bossColors(b.id));
      // Auto-fit the hull to the boss's collision radius. The four boss hulls
      // are authored at wildly different unit sizes, so a shared `scale` gives
      // NEMESIS a body that fills the viewport and GOLIATH one that gets lost.
      // Fitting to `radius` instead means the silhouette and the hurtbox can
      // never drift apart, whatever the hull is authored at.
      _box.makeEmpty();
      _box.setFromBufferAttribute(
        hull.body.getAttribute('position') as THREE.BufferAttribute,
      );
      const maxDim = Math.max(_box.max.x - _box.min.x, _box.max.y - _box.min.y);
      this.bossFit =
        maxDim > 0.0001 && b.scale > 0.0001
          ? (b.radius * BOSS_VISUAL_SPAN) / (maxDim * b.scale)
          : 1;

      this.bossView = new EntityView({
        hull,
        accent: bossColors(b.id)[2],
        theme: this.theme,
        panelLines: true,
        panelScale: 3.2,
        // Bosses fill a good part of the screen — the same reasoning as the
        // player hull, and a bigger payoff. The frequency cannot be derived
        // from the player value because `bossFit` rescales each hull to its own
        // collision radius, and those four differ by orders of magnitude.
        bump: 0.14,
        bumpScale: 2.0,
        bands: 3,
        rimStrength: 1.15,
        rimPower: 2.2,
        specStrength: 0.75,
        grain: 0.14,
        outline: { thickness: 0.0055 },
      });
      this.bossView.root.name = key;
      this.bossView.setScale(b.scale * this.bossFit);
      this.bossView.setVisible(true);
      this.group.add(this.bossView.root);
    }

    const v = this.bossView;
    v.setVisible(true);
    v.setPosition(b.x, b.y, Z.enemy - 0.4);
    v.setScale(
      b.scale * this.bossFit * (b.dying ? Math.max(0.1, 1 - b.deathT * 0.35) : 1),
    );
    v.setRotationZ(b.dying ? b.rotationSpin : Math.sin(t * 0.8) * 0.08);
    v.setRotationY(b.dying ? b.rotationSpin * 0.7 : b.angle * 0.25);

    // Entrance: the boss slides in with a dissolve-in.
    if (b.entrance < 1) {
      v.setEmissive(0.1 + Math.sin(t * 20) * 0.1);
      v.setOpacity(Math.min(1, b.entrance * 1.6));
    } else {
      v.setOpacity(1);
      const phaseGlow = (b.phase - 1) * 0.12;
      v.setEmissive(0.12 + phaseGlow + Math.sin(t * 2.2 + b.phase) * 0.06);
    }

    if (b.dying) {
      v.setPulse(2.5);
      v.setEmissive(0.4 + b.deathT * 2.5);
    } else {
      v.setPulse(0.6 + Math.sin(t * 1.8) * 0.25);
    }

    v.update(dt, t);
  }

  // -------------------------------------------------------------------------
  // Bullets
  // -------------------------------------------------------------------------

  syncBullets(world: World): void {
    let pi = 0;
    let ei = 0;
    const pb = this.playerBullets;
    const eb = this.enemyBullets;

    for (const b of world.bullets) {
      if (!b.active) continue;
      if (b.friendly) {
        if (pi >= 400) continue;
        writeBullet(pb, pi++, b);
        if (pb.instanceColor) {
          pb.setColorAt(pi - 1, b.color);
        }
      } else {
        if (ei >= 700) continue;
        writeBullet(eb, ei++, b);
        if (eb.instanceColor) eb.setColorAt(ei - 1, b.color);
      }
    }

    // Park the unused instances.
    hideRest(pb, pi, 400);
    hideRest(eb, ei, 700);

    pb.instanceMatrix.needsUpdate = true;
    eb.instanceMatrix.needsUpdate = true;
    if (pb.instanceColor) pb.instanceColor.needsUpdate = true;
    if (eb.instanceColor) eb.instanceColor.needsUpdate = true;
  }

  // -------------------------------------------------------------------------
  // Powerups
  // -------------------------------------------------------------------------

  syncPowerups(world: World, dt: number, t: number): void {
    for (let i = 0; i < world.powerups.length; i++) {
      const p = world.powerups[i];
      let view = this.powerupViews[i];
      const key = p.active ? p.kind : '';

      if (key !== this.powerupKey[i]) {
        this.powerupKey[i] = key;
        if (view) {
          view.setVisible(false);
          this.group.remove(view.root);
          view.dispose();
          this.powerupViews[i] = null;
          view = null;
        }
        if (key) {
          view = this.makePowerupView(p);
          this.powerupViews[i] = view;
          this.group.add(view.root);
        }
      }
      if (!view || !p.active) continue;

      view.setVisible(true);
      view.setPosition(p.x, p.y, p.z);
      view.setRotationY(p.rotation);
      view.setRotationZ(Math.sin(t * 2 + i) * 0.25);
      // Blink out near the end of its life.
      view.setOpacity(p.life < 3 ? (Math.sin(t * 14) * 0.5 + 0.5) : 1);
      view.setPulse(0.8);
      view.update(dt, t);
    }
  }

  private makePowerupView(p: Powerup): EntityView {
    const color = p.color;
    const hull: Hull = {
      body: powerupHull([color.r * 255, color.g * 255, color.b * 255]),
      glow: (() => {
        const core = sphere(0.22, 8);
        return fill(core, [255, 255, 255]);
      })(),
      radius: 0.5,
      engines: [],
    };
    return new EntityView({
      hull,
      accent: [color.r * 255, color.g * 255, color.b * 255],
      theme: this.theme,
      bands: 2,
      rimStrength: 1.4,
      rimPower: 1.8,
      specStrength: 0.9,
      grain: 0,
      emissive: 0.35,
      outline: { thickness: 0.004 },
    });
  }

  // -------------------------------------------------------------------------
  // Laser
  // -------------------------------------------------------------------------

  syncLaser(world: World, t: number): void {
    const p = world.player;
    const m = this.laser.mesh;
    if (!p.laserActive || p.dead) {
      // Fade out rather than snapping off.
      const cur = this.laser.material.uniforms.uIntensity.value;
      if (cur > 0.001) {
        const next = Math.max(0, cur - 0.08);
        this.laser.material.uniforms.uIntensity.value = next;
        m.visible = next > 0;
      } else {
        m.visible = false;
      }
      return;
    }

    m.visible = true;
    m.position.set(p.x, p.y, p.z + 0.35);
    m.scale.set(1, LASER_MAX_RANGE, 1);
    // The beam mesh is a plane anchored at the ship and extruded along +Y, so
    // it takes the SAME Z rotation the hull does to line up with the aim.
    m.rotation.z = THREE.MathUtils.degToRad(p.aimDeg);
    this.laser.material.uniforms.uTime.value = t;
    const target = 1;
    const cur = this.laser.material.uniforms.uIntensity.value;
    this.laser.material.uniforms.uIntensity.value = cur + (target - cur) * 0.4;
  }

  /**
   * Rendered beam rotation in degrees. The beam is drawn along the aim, so a
   * test can assert the *visual* actually lines up with where the ship is
   * pointing, which a screenshot of a fading beam cannot prove.
   */
  get laserRotationDeg(): number {
    return THREE.MathUtils.radToDeg(this.laser.mesh.rotation.z);
  }

  /** Move the crosshair to the pointer's world position, or hide it. */
  setCrosshair(x: number, y: number, visible: boolean): void {
    this.crosshair.setVisible(visible);
    if (visible) this.crosshair.setPosition(x, y, Z.player + 0.4);
  }

  /** Hide everything (used on scene transitions). */
  hideAll(): void {
    this.playerView.setVisible(false);
    for (const v of this.enemyViews) v?.setVisible(false);
    for (const v of this.powerupViews) v?.setVisible(false);
    this.bossView?.setVisible(false);
    this.laser.mesh.visible = false;
    // The crosshair is UI, not scenery, but "hide everything" has to mean
    // everything.
    this.crosshair.setVisible(false);
  }
}

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------

function writeBullet(mesh: THREE.InstancedMesh, i: number, b: Bullet): void {
  _p.set(b.x, b.y, b.z);
  // Style 4 = missile, 2 = heavy orb, everything else = fast bolt.
  // Stretch is a *velocity* cue, so keep it modest: past ~1.4 the bolt is
  // long enough that its own bloom halo reads as a second, bigger bullet.
  const stretch = b.style === 4 ? 1.1 : b.style === 2 ? 0.95 : 1.35;
  _e.set(0, 0, Math.atan2(-b.vx, b.vy) * -1);
  _q.setFromEuler(_e);
  const w = b.style === 2 ? 1.45 : 1;
  _s.set(w, stretch, w);
  _m.compose(_p, _q, _s);
  mesh.setMatrixAt(i, _m);
}

function hideRest(mesh: THREE.InstancedMesh, from: number, to: number): void {
  _m.makeScale(0, 0, 0);
  for (let i = from; i < to; i++) mesh.setMatrixAt(i, _m);
}

export function bossColors(id: BossId): [RGB, RGB, RGB] {
  switch (id) {
    case 'GOLIATH':
      return [[200, 200, 220], [80, 100, 180], [80, 200, 255]];
    case 'HYDRA':
      return [[220, 120, 255], [80, 40, 120], [180, 80, 220]];
    case 'PHANTOM':
      return [[120, 80, 220], [40, 30, 90], [140, 80, 255]];
    case 'NEMESIS':
      return [[255, 200, 80], [140, 100, 30], [255, 240, 140]];
  }
}
