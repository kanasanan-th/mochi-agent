import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import type { MonsterSpec } from '../types/scene.types';

/* Battle models: Swee (the minion), a low-poly dragon (the boss) and a hand
   painted forest (the arena). They are optimised .glb files embedded as data
   URIs so they load identically from vite and file://, and imported on demand
   so their base64 stays out of the first bundle. See models/CREDITS.md. */
const sweeGlb = () => import('../models/swee.glb?inline').then((m) => m.default);
const dragonGlb = () => import('../models/dragon.glb?inline').then((m) => m.default);
const forestGlb = () => import('../models/forest.glb?inline').then((m) => m.default);

const gltfLoader = new GLTFLoader();
gltfLoader.setMeshoptDecoder(MeshoptDecoder);

const loadGlb = (getUrl: () => Promise<string>): Promise<GLTF> =>
  getUrl().then((url) => new Promise<GLTF>((resolve, reject) => gltfLoader.load(url, resolve, undefined, reject)));

// Where a monster looks: toward the slime (left) and a little toward the camera.
const FACE_ANGLE = -Math.PI / 2 + 0.5;

/* Scales `model` so its height is `height`, stands it on y = 0 and centres it
   on x / z. Returns the box it ended up with. */
function fitModel(model: THREE.Object3D, height: number): THREE.Box3 {
  model.updateMatrixWorld(true);
  let box = new THREE.Box3().setFromObject(model);
  const size = box.getSize(new THREE.Vector3());
  model.scale.multiplyScalar(height / (size.y || 1));
  model.updateMatrixWorld(true);
  box = new THREE.Box3().setFromObject(model);
  const c = box.getCenter(new THREE.Vector3());
  model.position.set(model.position.x - c.x, model.position.y - box.min.y, model.position.z - c.z);
  model.updateMatrixWorld(true);
  return new THREE.Box3().setFromObject(model);
}

function collectMaterials(model: THREE.Object3D): THREE.MeshStandardMaterial[] {
  const mats = new Set<THREE.MeshStandardMaterial>();
  model.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    o.castShadow = false;
    o.frustumCulled = false; // skinned bounds are from the bind pose
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
      // Hit flashes tint these; textured PBR looks right with the scene lights.
      if (m.emissive) mats.add(m);
    }
  });
  return [...mats];
}

// ---------------------------------------------------------------------------
/* Roster. `height` is the finished height in scene units (the slime is ~0.4),
   so every monster towers over it by a similar, readable amount. */
// ---------------------------------------------------------------------------
const ghostGlb = () => import('../models/ghost.glb?inline').then((m) => m.default);
const golemGlb = () => import('../models/golem.glb?inline').then((m) => m.default);
const batGlb = () => import('../models/bat.glb?inline').then((m) => m.default);

export const ROSTER: Record<string, MonsterSpec> = {
  swee: { load: sweeGlb, height: 1.2, tier: 'normal', name: 'Swee', x: 1.15 },
  ghost: { load: ghostGlb, height: 1.3, tier: 'normal', name: 'Ghost', x: 1.1 },
  golem: { load: golemGlb, height: 1.9, tier: 'heavy', name: 'Golem', x: 0.95 },
  bat: { load: batGlb, height: 2.2, tier: 'boss', name: 'Bat Beastman', x: 1.05, tint: 0.4 },
  dragon: { load: dragonGlb, height: 2.5, tier: 'boss', name: 'Dragon', x: 1.35, clip: true }
};

const pick = <T>(list: readonly T[]): T => list[Math.floor(Math.random() * list.length)];

/* Which monster answers a prompt: heavy work (edit mode) meets the golem,
   high effort meets a boss, anything else a light monster. */
export function pickMonster({ mode = 'ask', effort = 'medium' }: { mode?: string; effort?: string } = {}): string {
  if (effort === 'high') return pick(['dragon', 'bat']);
  if (mode === 'edit') return 'golem';
  return pick(['swee', 'ghost']);
}

/* Builds a monster that fills in when its .glb arrives. userData: body (the
   holder to squash), mixer (if it has a clip), materials (hit flashes). */
export function buildMonster3D(id: string): THREE.Group {
  const spec = ROSTER[id];
  const g = new THREE.Group();
  loadGlb(spec.load)
    .then((gltf) => {
      const holder = new THREE.Group();
      const model = gltf.scene;
      model.updateMatrixWorld(true);
      holder.rotation.y = FACE_ANGLE; // modelled facing +Z

      let mixer: THREE.AnimationMixer | null = null;
      if (spec.clip) {
        // Turn it so its head points at the slime, whatever way it was modelled.
        const ends: { head?: THREE.Object3D; tail?: THREE.Object3D } = {};
        model.traverse((o) => {
          if (o.name?.startsWith('Head_')) ends.head = o;
          if (o.name?.startsWith('Tail_')) ends.tail = o;
        });
        if (ends.head && ends.tail) {
          const a = ends.head.getWorldPosition(new THREE.Vector3());
          const b = ends.tail.getWorldPosition(new THREE.Vector3());
          holder.rotation.y = FACE_ANGLE - Math.atan2(a.x - b.x, a.z - b.z);
        }
        if (gltf.animations?.length) {
          mixer = new THREE.AnimationMixer(model);
          /* The clip heaves the whole body up and down (reads as hopping); keep the
             rotations (wings, jaw, tail) but drop any animated translation. */
          const clip = gltf.animations[0];
          clip.tracks = clip.tracks.filter((tr) => !(tr.name.endsWith('.position') && tr.times.length > 2));
          mixer.clipAction(clip).play();
        }
      }
      if (spec.tint) {
        // Flat sculpt with a bright base colour: darken so it sits in the dusk lighting.
        model.traverse((o) => {
          if (!(o instanceof THREE.Mesh)) return;
          for (const mat of Array.isArray(o.material) ? o.material : [o.material])
            mat.color?.multiplyScalar(spec.tint ?? 1);
        });
      }
      fitModel(model, spec.height);
      holder.add(model);
      g.add(holder);
      Object.assign(g.userData, { modelReady: true, body: holder, mixer, materials: collectMaterials(model) });
    })
    .catch((err) => {
      // The battle still runs without it, but say why so a missing model is not a mystery.
      g.userData.error = String(err instanceof Error ? err.message : err);
      console.error(`[monster] could not load ${id}:`, err);
    });
  return g;
}

// ---------------------------------------------------------------------------
/* Forest arena: a painted diorama, shrunk to sit under the fighters.
   Resolves to a group (or null if it cannot load). */
// ---------------------------------------------------------------------------
export function loadForest3D(width = 5.2): Promise<THREE.Group | null> {
  return loadGlb(forestGlb)
    .then((gltf) => {
      const model = gltf.scene;
      model.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(model);
      const size = box.getSize(new THREE.Vector3());
      const s = width / Math.max(size.x, size.z, 1e-3);
      model.scale.setScalar(s);
      model.updateMatrixWorld(true);
      const b2 = new THREE.Box3().setFromObject(model);
      const c = b2.getCenter(new THREE.Vector3());
      model.position.set(-c.x, -b2.min.y, -c.z);
      model.traverse((o) => {
        o.frustumCulled = false;
        // The painted textures are dark; lift them so the arena reads in the small overlay.
        if (!(o instanceof THREE.Mesh)) return;
        for (const mat of Array.isArray(o.material) ? o.material : o.material ? [o.material] : [])
          mat.color?.multiplyScalar(1.7);
      });
      const g = new THREE.Group();
      g.add(model);
      return g;
    })
    .catch(() => null);
}
