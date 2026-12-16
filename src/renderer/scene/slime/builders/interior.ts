import * as THREE from 'three';
import { BUBBLE_FRAG, CAUSTIC_FRAG, FLAT_VERT, SHADOW_FRAG, VIEW_VERT } from '../shaders';
import { makeGlowMaterial } from '../materials';
import type { BubbleState, ShaderMesh } from '../../../types/scene.types';

export interface SlimeInterior {
  inner: THREE.Group;
  core: ShaderMesh;
  coreHalo: ShaderMesh;
  bubbles: BubbleState[];
  shadow: ShaderMesh;
  caustic: ShaderMesh;
}

/* Real objects inside the gel (seen through the clear front wall): a glowing
   nucleus, suspended bubbles, and a soft shadow + caustic on the ground. */
export function buildSlimeInterior(
  glow: THREE.IUniform<THREE.Color>,
  slimeRoot: THREE.Group,
  scene: THREE.Scene
): SlimeInterior {
  const inner = new THREE.Group();
  const core: ShaderMesh = new THREE.Mesh(
    new THREE.SphereGeometry(0.15, 28, 20),
    makeGlowMaterial(glow, 1.1, 0.95, 1.0)
  );
  const coreHalo: ShaderMesh = new THREE.Mesh(
    new THREE.SphereGeometry(0.36, 28, 20),
    makeGlowMaterial(glow, 2.4, 0.38, 1.0)
  );
  core.renderOrder = coreHalo.renderOrder = 1.5;
  inner.add(coreHalo, core);

  const bubbleMat = new THREE.ShaderMaterial({
    vertexShader: VIEW_VERT,
    fragmentShader: BUBBLE_FRAG,
    transparent: true,
    depthWrite: false
  });
  const bubbles: BubbleState[] = [];
  const bubbleGeo = new THREE.SphereGeometry(1, 14, 10);
  for (let i = 0; i < 9; i++) {
    const m = new THREE.Mesh(bubbleGeo, bubbleMat);
    m.renderOrder = 1.6;
    const seed = (Math.sin(i * 12.9898 + 4.1) * 43758.5453) % 1;
    const a = Math.abs(seed);
    const b = Math.abs((Math.sin(i * 78.233 + 1.7) * 43758.5453) % 1);
    bubbles.push({
      mesh: m,
      bx: (a - 0.5) * 1.0,
      bz: (b - 0.5) * 0.5,
      r: 0.03 + b * 0.05,
      speed: 0.05 + a * 0.05,
      off: b
    });
    inner.add(m);
  }
  slimeRoot.add(inner);

  // Ground shadow (dark) and caustic (light that passes through the gel).
  const flat = (frag: string, order: number, blending: THREE.Blending): ShaderMesh => {
    const mesh: ShaderMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.ShaderMaterial({
        uniforms: { uOpacity: { value: 0.4 }, uColor: glow },
        vertexShader: FLAT_VERT,
        fragmentShader: frag,
        transparent: true,
        depthWrite: false,
        blending
      })
    );
    mesh.rotation.x = -Math.PI / 2;
    mesh.renderOrder = order;
    scene.add(mesh);
    return mesh;
  };
  const shadow = flat(SHADOW_FRAG, -1, THREE.NormalBlending);
  const caustic = flat(CAUSTIC_FRAG, -0.5, THREE.AdditiveBlending);
  return { inner, core, coreHalo, bubbles, shadow, caustic };
}
