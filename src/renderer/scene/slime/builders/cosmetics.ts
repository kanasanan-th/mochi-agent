import * as THREE from 'three';
import { makeFlameMaterial } from '../materials';
import type { ShaderMesh } from '../../../types/scene.types';

export interface Cosmetic3D {
  halo: THREE.Group;
  haloOuter: THREE.Mesh<THREE.TorusGeometry, THREE.MeshBasicMaterial>;
  haloInner: THREE.Mesh<THREE.TorusGeometry, THREE.MeshBasicMaterial>;
  haloShards: THREE.Mesh<THREE.OctahedronGeometry, THREE.MeshBasicMaterial>[];
  darkAura: THREE.Group;
  darkWisps: ShaderMesh[];
  manaOrbs: THREE.Group;
  manaOrbList: THREE.Mesh<THREE.OctahedronGeometry, THREE.MeshBasicMaterial>[];
  crown: THREE.Group;
}

/* Unlockable 3D accessories: Dual Radiant Halo, Demon Lord Dark Aura, Orbiting Mana Orbs & Mini Crown. */
export function buildCosmetics(slimeRoot: THREE.Group, scene: THREE.Scene): Cosmetic3D {
  // 1. Upgraded Dual Rotating Radiant Halo + 4 Orbiting Light Shards
  const halo = new THREE.Group();
  const haloOuter = new THREE.Mesh(
    new THREE.TorusGeometry(0.46, 0.026, 12, 42),
    new THREE.MeshBasicMaterial({ color: 0xbef0ff, transparent: true, opacity: 0.88 })
  );
  haloOuter.rotation.x = Math.PI / 2;
  const haloInner = new THREE.Mesh(
    new THREE.TorusGeometry(0.32, 0.014, 10, 32),
    new THREE.MeshBasicMaterial({ color: 0xffe9a8, transparent: true, opacity: 0.8 })
  );
  haloInner.rotation.x = Math.PI / 2;
  halo.add(haloOuter, haloInner);
  const haloShards: THREE.Mesh<THREE.OctahedronGeometry, THREE.MeshBasicMaterial>[] = [];
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    const shard = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.045),
      new THREE.MeshBasicMaterial({ color: i % 2 === 0 ? 0xffffff : 0x8be2ff, transparent: true, opacity: 0.92 })
    );
    shard.position.set(Math.cos(a) * 0.46, 0, Math.sin(a) * 0.46);
    halo.add(shard);
    haloShards.push(shard);
  }
  halo.rotation.order = 'XZY'; // tilt (X/Z) wraps the spin (Y)
  halo.position.set(0, 1.18, 0);
  halo.visible = false;
  for (const m of halo.children) m.renderOrder = 6;
  slimeRoot.add(halo);

  // 2. Demon Lord Dark Aura (swirling obsidian + electric violet-indigo flame wisps)
  const darkAura = new THREE.Group();
  const darkWisps: ShaderMesh[] = [];
  for (let i = 0; i < 12; i++) {
    const isCore = i % 2 === 0;
    /* Soft noise-eroded flame tongue (billboard quad + flame shader) instead
       of a hard-edged cone: dark obsidian core tongues and violet-lit edges. */
    const wisp: ShaderMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(isCore ? 0.34 : 0.26, isCore ? 0.62 : 0.5),
      makeFlameMaterial(i * 1.37, isCore ? 0x1a102b : 0x5a2fe0, isCore ? 0x6a3fd0 : 0xc9b3ff, {
        blending: isCore ? THREE.NormalBlending : THREE.AdditiveBlending
      })
    );
    const angle = (i / 12) * Math.PI * 2;
    const rad = 0.78 + (i % 3) * 0.14;
    wisp.userData = { angle, rad, phase: i * 0.85, speed: 1.4 + (i % 3) * 0.45 };
    wisp.renderOrder = 0;
    darkAura.add(wisp);
    darkWisps.push(wisp);
  }
  darkAura.visible = false;
  scene.add(darkAura);

  // 3. Orbiting Mana Crystals (shown with Magic Ring or during Magic Practice!)
  const manaOrbs = new THREE.Group();
  const manaOrbList: THREE.Mesh<THREE.OctahedronGeometry, THREE.MeshBasicMaterial>[] = [];
  for (let i = 0; i < 3; i++) {
    const orb = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.075),
      new THREE.MeshBasicMaterial({ color: i === 1 ? 0xffe599 : 0x8be2ff, transparent: true, opacity: 0.92 })
    );
    orb.renderOrder = 6;
    orb.userData = { offset: (i / 3) * Math.PI * 2 };
    manaOrbs.add(orb);
    manaOrbList.push(orb);
  }
  manaOrbs.visible = false;
  scene.add(manaOrbs);

  // 4. Sovereign Mini Crown
  const crown = new THREE.Group();
  const goldMat = new THREE.MeshBasicMaterial({ color: 0xf4cc68 });
  const rimMat = new THREE.MeshBasicMaterial({ color: 0x244263 });
  const gemMat = new THREE.MeshBasicMaterial({ color: 0x7cc4f2 });
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.2, 0.11, 18), goldMat);
  const bandEdge = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.21, 0.03, 18), rimMat);
  bandEdge.position.y = -0.05;
  crown.add(bandEdge, band);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    const spike = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.13, 4), goldMat);
    spike.position.set(Math.cos(a) * 0.19, 0.1, Math.sin(a) * 0.19);
    crown.add(spike);
  }
  const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.055), gemMat);
  gem.position.set(0, 0.03, 0.23);
  crown.add(gem);
  crown.position.set(0, 0.94, 0.02);
  crown.rotation.x = 0.08;
  crown.visible = false;
  for (const m of crown.children) m.renderOrder = 6;
  slimeRoot.add(crown);
  return { halo, haloOuter, haloInner, haloShards, darkAura, darkWisps, manaOrbs, manaOrbList, crown };
}
