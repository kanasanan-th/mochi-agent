import * as THREE from 'three';

/* A straw-and-wood training target the slime practises on when idle. */
export function buildDummy(): THREE.Group {
  const d = new THREE.Group();
  const wood = new THREE.MeshBasicMaterial({ color: 0x8a5a34 });
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.045, 0.55, 8), wood);
  post.position.y = 0.275;
  d.add(post);
  const base = new THREE.Mesh(
    new THREE.CylinderGeometry(0.16, 0.18, 0.04, 14),
    new THREE.MeshBasicMaterial({ color: 0x5b3b22 })
  );
  base.position.y = 0.02;
  d.add(base);
  const board = new THREE.Group();
  [
    [0.19, 0xf4efe2],
    [0.145, 0xd8453d],
    [0.1, 0xf4efe2],
    [0.055, 0xd8453d],
    [0.02, 0xffc84a]
  ].forEach(([r, c], i) => {
    const ring = new THREE.Mesh(new THREE.CircleGeometry(r, 28), new THREE.MeshBasicMaterial({ color: c }));
    ring.position.z = 0.002 * (i + 1);
    board.add(ring);
  });
  board.position.set(0, 0.5, 0.03);
  d.add(board);
  d.userData.board = board;
  d.position.set(0.98, -0.5, 0.1);
  d.visible = false;
  d.scale.setScalar(0.001);
  return d;
}
