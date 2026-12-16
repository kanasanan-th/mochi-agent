import * as THREE from 'three';
import { makeMeadowTexture, makeTuftTexture } from './meadow';
import { makeGlowTexture } from '../sprites';
import { makeRingMaterial } from '../materials';
import { FLAT_VERT, WARP_FRAG } from '../shaders';
import { toColor } from '../palettes';
import type { RingUniforms, ShaderMesh } from '../../../types/scene.types';

export interface MeadowParts {
  meadow: THREE.Group;
  backdrop: THREE.Mesh;
  tufts: THREE.Mesh[];
  herb: THREE.Group;
}

/* Wide sunlit painterly anime meadow strictly BEHIND the slime (spread along X-axis). */
export function buildMeadowParts(herbX: number): MeadowParts {
  const meadow = new THREE.Group();
  meadow.position.set(0, -0.06, -0.56);

  const meadowTex = makeMeadowTexture();
  const backdrop = new THREE.Mesh(
    new THREE.PlaneGeometry(3.65, 1.38),
    new THREE.MeshBasicMaterial({ map: meadowTex, transparent: true, depthWrite: false })
  );
  backdrop.position.set(0, 0.42, 0);
  backdrop.renderOrder = -2;
  meadow.add(backdrop);

  // Edible sunlit meadow tufts on left & right flanks (curved painted sprites, no spiky cones!)
  const tuftTex = makeTuftTexture();
  const tufts: THREE.Mesh[] = [];
  const tuftXs = [-1.18, -0.78, 0.78, 1.18];
  for (let tIdx = 0; tIdx < tuftXs.length; tIdx++) {
    const tx = tuftXs[tIdx];
    const tuft = new THREE.Mesh(
      new THREE.PlaneGeometry(0.48, 0.48),
      new THREE.MeshBasicMaterial({ map: tuftTex, transparent: true, depthWrite: false })
    );
    tuft.position.set(tx, 0.22, 0.08);
    tuft.renderOrder = -1;
    tuft.userData = { x: tx, regrow: 1, phase: tIdx * 1.4 };
    meadow.add(tuft);
    tufts.push(tuft);
  }

  // Glowing Hipokute herb (Tensura) on left/right flank behind slime
  const herb = new THREE.Group();
  const leafMat = new THREE.MeshBasicMaterial({ color: 0x6ef0be, depthWrite: false });
  const budMat = new THREE.MeshBasicMaterial({ color: 0xd0f8ff, depthWrite: false });
  for (let i = 0; i < 3; i++) {
    const leaf = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.28, 5), leafMat);
    leaf.position.y = 0.14;
    leaf.rotation.z = (i - 1) * 0.46;
    leaf.renderOrder = -1;
    herb.add(leaf);
  }
  const bud = new THREE.Mesh(new THREE.SphereGeometry(0.065, 12, 12), budMat);
  bud.position.y = 0.29;
  bud.renderOrder = -1;
  herb.add(bud);
  herb.position.set(herbX, 0.02, 0.12);
  herb.visible = false;
  meadow.add(herb);
  herb.userData.base = 1.45;
  return { meadow, backdrop, tufts, herb };
}

export function buildRing(uniforms: RingUniforms): ShaderMesh {
  const ring: ShaderMesh = new THREE.Mesh(new THREE.PlaneGeometry(3.0, 3.0), makeRingMaterial(uniforms));
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = -0.5;
  ring.renderOrder = 0;
  return ring;
}

export function createRingUniforms(): RingUniforms {
  return {
    uTime: { value: 0 },
    uAlpha: { value: 0 },
    uLine: { value: 1 },
    uColor: { value: toColor('#6fd3ff') }
  };
}

export function buildAura(): THREE.Sprite {
  const mat = new THREE.SpriteMaterial({
    map: makeGlowTexture(),
    transparent: true,
    opacity: 0,
    depthWrite: false
  });
  const aura = new THREE.Sprite(mat);
  aura.scale.set(3.0, 3.0, 1);
  aura.position.set(0, 0.25, -0.6);
  aura.renderOrder = 0;
  return aura;
}

/* Column of light the slime warps in on. */
export function buildWarp(): ShaderMesh {
  const warp: ShaderMesh = new THREE.Mesh(
    new THREE.CylinderGeometry(0.34, 0.34, 1.7, 32, 1, true),
    new THREE.ShaderMaterial({
      uniforms: { uOpacity: { value: 0 }, uTime: { value: 0 } },
      vertexShader: FLAT_VERT,
      fragmentShader: WARP_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide
    })
  );
  warp.renderOrder = 4;
  warp.visible = false;
  return warp;
}
