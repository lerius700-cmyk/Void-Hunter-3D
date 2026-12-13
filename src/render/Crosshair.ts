/**
 * VOID HUNTER 3D — the spatial crosshair.
 *
 * A red reticle drawn IN the world at the pointer's position on the play
 * plane. It is a `THREE.Sprite`, so it always faces the camera without any
 * rotation code, and its texture is painted procedurally into a canvas at
 * boot — the project ships no image assets.
 *
 * `depthTest: false` keeps it on top of everything: a reticle you cannot see
 * behind a ship is worse than useless, and this is an aiming aid, not a piece
 * of scenery.
 */
import * as THREE from 'three';
import { css, PALETTE } from '../core/palette';

/** Texture size in px. */
const TEX_SIZE = 128;

/** World-space size of the reticle. */
const SIZE = 1.2;

export class Crosshair {
  readonly object: THREE.Sprite;

  /** How many pixels of the reticle texture are actually painted. */
  private paintedPixels = 0;

  constructor() {
    this.object = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: this.buildReticleTexture(),
        transparent: true,
        depthTest: false,
        depthWrite: false,
        // The reticle is UI, not lit scenery: it must not be dimmed by the
        // scene's lighting or the post-FX grade.
        toneMapped: false,
      }),
    );
    this.object.name = 'crosshair';
    this.object.scale.set(SIZE, SIZE, 1);
    this.object.renderOrder = 30;
    this.object.visible = false;
  }

  /**
   * Paint the reticle: four arms with a gap in the middle plus a centre dot, in
   * red. Drawn on a transparent canvas so the sprite's alpha is the mask.
   */
  private buildReticleTexture(): THREE.CanvasTexture {
    const cv = document.createElement('canvas');
    cv.width = TEX_SIZE;
    cv.height = TEX_SIZE;
    const g = cv.getContext('2d');
    if (!g) return new THREE.CanvasTexture(cv);

    const c = TEX_SIZE / 2;
    g.clearRect(0, 0, TEX_SIZE, TEX_SIZE);
    // The palette's danger red, so the reticle belongs to the same palette as
    // every other colour in the game (and stays red when the theme rotates).
    const reticle = css(PALETTE.r);
    g.strokeStyle = reticle;
    g.fillStyle = reticle;
    g.lineWidth = 7;
    g.lineCap = 'round';

    // Four arms, with a gap so the reticle reads as a sight rather than a blob.
    const gap = 18;
    const reach = 50;
    const arms: [number, number][] = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ];
    for (const [dx, dy] of arms) {
      g.beginPath();
      g.moveTo(c + dx * gap, c + dy * gap);
      g.lineTo(c + dx * reach, c + dy * reach);
      g.stroke();
    }

    // Centre dot.
    g.beginPath();
    g.arc(c, c, 5, 0, Math.PI * 2);
    g.fill();

    // Count the painted pixels while the canvas is still in hand. A blank
    // texture would still project to the right screen position, so the harness
    // needs to know there is something to see.
    const data = g.getImageData(0, 0, TEX_SIZE, TEX_SIZE).data;
    let painted = 0;
    for (let i = 3; i < data.length; i += 4) if (data[i] > 0) painted += 1;
    this.paintedPixels = painted;

    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.generateMipmaps = false;
    return tex;
  }

  /**
   * How many pixels of the reticle texture are actually painted. A blank
   * texture would still project to the right screen position, so the harness
   * needs to know there is something to see.
   */
  get opaquePixels(): number {
    return this.paintedPixels;
  }

  setVisible(v: boolean): void {
    this.object.visible = v;
  }

  setPosition(x: number, y: number, z: number): void {
    this.object.position.set(x, y, z);
  }
}
