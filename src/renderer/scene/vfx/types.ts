import type * as THREE from 'three';

export type Vec3 = [number, number, number];
export type Rgb = Vec3;

/** Shared uniform holding the render-target height in pixels (point-size scaling). */
export interface ViewUniforms {
  uHeight: THREE.IUniform<number>;
}

/** Camera-facing quad with a shader material. */
export type Billboard = THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;

/** A running effect owned by VfxSystem. update() returns false once it has finished. */
export interface Effect {
  update: (dt: number, age: number) => boolean;
  dispose: () => void;
}

export interface ActiveEffect extends Effect {
  age: number;
}

export interface Timer {
  left: number;
  fn: () => void;
}

export interface ParticleOptions {
  max?: number;
  additive?: boolean;
  hard?: number;
}

export interface EmitOptions {
  pos: THREE.Vector3;
  vel?: Vec3;
  life?: number;
  size?: number;
  sizeEnd?: number;
  color?: Rgb;
  colorEnd?: Rgb | null;
  alpha?: number;
  gravity?: number;
  drag?: number;
}

export interface ParticleState {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  age: number;
  size: number;
  sizeEnd: number;
  color: Rgb;
  colorEnd: Rgb;
  alpha: number;
  gravity: number;
  drag: number;
}

export interface ImpactOptions {
  color?: number;
  color2?: number;
  power?: number;
  sparks?: number;
  smoke?: boolean;
  ground?: boolean;
  groundY?: number;
  drops?: boolean;
}

export interface HitOptions {
  onHit?: () => void;
}

export interface BlackHoleOptions {
  duration?: number;
}

export type VfxSkill = 'fireball' | 'slime_bullet' | 'black_hole' | 'lightning' | 'ice_shards';

/** What each effect module needs from VfxSystem (single shared state lives there). */
export interface VfxContext {
  readonly scene: THREE.Object3D;
  readonly view: ViewUniforms;
  add: (fx: Effect) => ActiveEffect;
  billboard: (material: THREE.ShaderMaterial, w: number, h: number, order?: number) => Billboard;
  face: (mesh: THREE.Object3D) => void;
  mat: (
    frag: string,
    uniforms: Record<string, THREE.IUniform>,
    additive?: boolean,
    depthTest?: boolean
  ) => THREE.ShaderMaterial;
  impact: (at: THREE.Vector3, opts?: ImpactOptions) => void;
}
