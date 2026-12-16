import * as THREE from 'three';
import { PALETTES, toColor } from '../palettes';
import { createCanvas, get2d } from '../canvas';
import { makeBodyMaterial } from '../materials';
import type { BodyUniforms } from '../../../types/scene.types';

/* Plump dome with a flatter underside, after the slime reference sheet. */
export function sculptSlimePoint(x: number, y: number, z: number): THREE.Vector3 {
  let sx = x * 1.22;
  let sz = z * 1.12;
  let sy = y;
  if (sy < 0) {
    sy *= 0.5;
    const flare = 1 + Math.abs(sy) * 0.5;
    sx *= flare;
    sz *= flare;
  } else {
    sy *= 0.9;
  }
  return new THREE.Vector3(sx, sy, sz);
}

export interface SlimeBody {
  root: THREE.Group;
  faceCanvas: HTMLCanvasElement;
  faceCtx: CanvasRenderingContext2D;
  faceTexture: THREE.CanvasTexture;
  uniforms: BodyUniforms;
  backMesh: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>;
  frontMesh: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>;
}

/* The jelly dome: two shader walls (far and near) sharing one sculpted sphere, plus the face canvas. */
export function buildSlimeBody(): SlimeBody {
  const root = new THREE.Group();

  const geo = new THREE.SphereGeometry(1.0, 72, 54);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const p = sculptSlimePoint(pos.getX(i), pos.getY(i), pos.getZ(i));
    pos.setXYZ(i, p.x, p.y, p.z);
  }
  geo.computeVertexNormals();

  // Face canvas: 1.6 x 0.9 local units, 200 px per unit.
  const faceCanvas = createCanvas(320, 180);
  const faceCtx = get2d(faceCanvas);
  const faceTexture = new THREE.CanvasTexture(faceCanvas);
  faceTexture.generateMipmaps = false;
  faceTexture.minFilter = THREE.LinearFilter;

  const palette = PALETTES.idle;
  const uniforms: BodyUniforms = {
    uTop: { value: toColor(palette.top) },
    uBottom: { value: toColor(palette.bottom) },
    uDeep: { value: toColor(palette.deep) },
    uGlow: { value: toColor(palette.glow) },
    uGlowAmt: { value: 0 },
    uCrawlPhase: { value: 0 },
    uCrawlAmt: { value: 0 },
    uCrawlDir: { value: 1 },
    uInertia: { value: new THREE.Vector2(0, 0) },
    uRipple: { value: 0 },
    uTime: { value: 0 },
    uDusk: { value: 0 },
    uBack: { value: 0 },
    uFace: { value: faceTexture },
    uFaceRect: { value: new THREE.Vector4(-0.8, -0.12, 0.8, 0.78) }
  };

  const backMesh = new THREE.Mesh(geo, makeBodyMaterial(uniforms, true));
  backMesh.renderOrder = 1;
  const frontMesh = new THREE.Mesh(geo, makeBodyMaterial(uniforms, false));
  frontMesh.renderOrder = 2;
  root.add(backMesh, frontMesh);
  return { root, faceCanvas, faceCtx, faceTexture, uniforms, backMesh, frontMesh };
}
