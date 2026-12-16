import * as THREE from 'three';
import {
  FLAME_FRAG,
  FLAME_VERT,
  FX_FRAG,
  RING_FRAG,
  RING_VERT,
  BODY_FRAG,
  BODY_VERT,
  VIEW_VERT,
  GLOW_FRAG
} from './shaders';
import type { BodyUniforms, RingUniforms } from '../../types/scene.types';

/* Additive glow quad for a skill: kind 0 water blade, 1 megiddo beam, 2 steel thread. */
export function makeFxMaterial(kind: number, color: number, core: number, seed: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 1 },
      uKind: { value: kind },
      uSeed: { value: seed },
      uColor: { value: new THREE.Color(color) },
      uCore: { value: new THREE.Color(core) }
    },
    vertexShader: FLAME_VERT,
    fragmentShader: FX_FRAG,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  });
}

export function setFxOpacity(mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>, v: number): void {
  const material: THREE.Material = mesh.material;
  if (material instanceof THREE.ShaderMaterial && material.uniforms) material.uniforms.uOpacity.value = v;
  else material.opacity = v;
}

/* Noise-eroded flame tongue (dark aura wisps and the black flame orb). */
export function makeFlameMaterial(
  seed: number,
  base: number,
  hot: number,
  opts: { opacity?: number; blending?: THREE.Blending } = {}
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: opts.opacity ?? 0 },
      uSeed: { value: seed },
      uBase: { value: new THREE.Color(base) },
      uHot: { value: new THREE.Color(hot) }
    },
    vertexShader: FLAME_VERT,
    fragmentShader: FLAME_FRAG,
    transparent: true,
    depthWrite: false,
    ...(opts.blending === undefined ? {} : { blending: opts.blending })
  });
}

/* One wall of the jelly body: the back (inside) face or the front face. */
export function makeBodyMaterial(uniforms: BodyUniforms, back: boolean): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { ...uniforms, uBack: { value: back ? 1 : 0 } },
    vertexShader: BODY_VERT,
    fragmentShader: BODY_FRAG,
    transparent: true,
    depthWrite: false,
    side: back ? THREE.BackSide : THREE.FrontSide
  });
}

export function makeRingMaterial(uniforms: RingUniforms): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms,
    vertexShader: RING_VERT,
    fragmentShader: RING_FRAG,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide
  });
}

/* Soft additive glow sphere seen through the gel (nucleus and halo). */
export function makeGlowMaterial(
  color: THREE.IUniform<THREE.Color>,
  power: number,
  opacity: number,
  strength: number
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: color, // shared: follows the state's glow colour
      uPower: { value: power },
      uOpacity: { value: opacity },
      uStrength: { value: strength }
    },
    vertexShader: VIEW_VERT,
    fragmentShader: GLOW_FRAG,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  });
}
