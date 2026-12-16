import * as THREE from 'three';
import { makeGlowTexture } from '../sprites';

/* Extra treats that turn up in the meadow: each one is eaten differently. */
export function buildFoodGroups(): Record<string, THREE.Group> {
  const basic = (color: number, extra: THREE.MeshBasicMaterialParameters = {}) =>
    new THREE.MeshBasicMaterial({ color, depthWrite: false, ...extra });
  const addTo = <T extends THREE.Object3D>(g: THREE.Group, mesh: T, y = 0, order = -1): T => {
    mesh.position.y = y;
    mesh.renderOrder = order;
    g.add(mesh);
    return mesh;
  };

  // Berries: a cluster on a short leafy stem.
  const berry = new THREE.Group();
  [
    [-0.07, 0.07, 0.075],
    [0.06, 0.06, 0.07],
    [0, 0.17, 0.08]
  ].forEach(([x, y, r], i) => {
    const b = new THREE.Mesh(new THREE.SphereGeometry(r, 14, 12), basic(i === 2 ? 0xc78bff : 0x9a62f0));
    b.position.x = x;
    addTo(berry, b, y);
    const shine = new THREE.Mesh(new THREE.SphereGeometry(r * 0.22, 8, 8), basic(0xf3e3ff));
    shine.position.set(x - r * 0.35, y + r * 0.35, r * 0.7);
    shine.renderOrder = -1;
    berry.add(shine);
  });
  const leaf = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.18, 5), basic(0x6ee08a));
  leaf.rotation.z = -0.9;
  leaf.position.x = 0.07;
  addTo(berry, leaf, 0.24);
  // Mushroom: cream stem, orange cap with pale dots.
  const mush = new THREE.Group();
  addTo(mush, new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.06, 0.14, 12), basic(0xf4e8cf)), 0.07);
  addTo(
    mush,
    new THREE.Mesh(new THREE.SphereGeometry(0.15, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2), basic(0xff8a4a)),
    0.14
  );
  [
    [-0.06, 0.25, 0.1],
    [0.07, 0.23, 0.05],
    [0, 0.29, -0.02]
  ].forEach(([x, y, z]) => {
    const d = new THREE.Mesh(new THREE.SphereGeometry(0.022, 8, 8), basic(0xfff3df));
    d.position.set(x, y, z + 0.06);
    d.renderOrder = -1;
    mush.add(d);
  });
  // Data crystal: floats and glows (given as a reward for finished work).
  const crystal = new THREE.Group();
  const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.12, 0), basic(0x7ff0ff));
  gem.scale.set(0.75, 1.3, 0.75);
  addTo(crystal, gem, 0.22);
  const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.07, 0), basic(0xffffff));
  core.scale.set(0.75, 1.3, 0.75);
  addTo(crystal, core, 0.22, 0);
  const glowSprite = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: makeGlowTexture(),
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      color: 0x6fe8ff
    })
  );
  glowSprite.scale.set(0.9, 0.9, 1);
  glowSprite.position.y = 0.22;
  crystal.add(glowSprite);
  crystal.userData.spin = gem;
  const treats: Record<string, THREE.Group> = { berry, mushroom: mush, crystal };
  for (const g of Object.values(treats)) {
    g.userData.base = 1.5;
    g.position.set(0.68, 0.02, 0.12);
    g.visible = false;
  }
  return treats;
}
