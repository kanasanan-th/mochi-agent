import type * as THREE from 'three';

/* Shared types for the 3D slime scene (src/renderer/scene). */

export interface PaletteDef {
  top: string;
  bottom: string;
  deep: string;
  glow: string;
  glowAmt: number;
}

export interface PixelSpriteDef {
  fill: string;
  outline: string | null;
  rows: string[];
}

export interface PixelSprite {
  tex: THREE.CanvasTexture;
  aspect: number;
  pixels: number;
}

export type BodyUniforms = {
  uTop: THREE.IUniform<THREE.Color>;
  uBottom: THREE.IUniform<THREE.Color>;
  uDeep: THREE.IUniform<THREE.Color>;
  uGlow: THREE.IUniform<THREE.Color>;
  uGlowAmt: THREE.IUniform<number>;
  uCrawlPhase: THREE.IUniform<number>;
  uCrawlAmt: THREE.IUniform<number>;
  uCrawlDir: THREE.IUniform<number>;
  uInertia: THREE.IUniform<THREE.Vector2>;
  uRipple: THREE.IUniform<number>;
  uTime: THREE.IUniform<number>;
  uDusk: THREE.IUniform<number>;
  uBack: THREE.IUniform<number>;
  uFace: THREE.IUniform<THREE.Texture>;
  uFaceRect: THREE.IUniform<THREE.Vector4>;
};

export type RingUniforms = {
  uTime: THREE.IUniform<number>;
  uAlpha: THREE.IUniform<number>;
  uLine: THREE.IUniform<number>;
  uColor: THREE.IUniform<THREE.Color>;
};

export type ShaderMesh = THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
export type BasicMesh = THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;

export interface BubbleState {
  mesh: THREE.Mesh;
  bx: number;
  bz: number;
  r: number;
  speed: number;
  off: number;
}

export interface Fidget {
  type: string;
  age: number;
  dur: number;
  flag: boolean;
  flag2?: boolean;
}

export type PracticePhase = 'walk' | 'aim' | 'watch' | 'cheer';

export interface Practice {
  skill: string;
  phase: PracticePhase;
  t: number;
  casts: number;
  maxCasts: number;
  wait: number;
}

export interface BattleOrb {
  mesh: THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicMaterial>;
  age: number;
  maxAge: number;
  sx: number;
  sy: number;
}

export interface BattleState {
  active: boolean;
  skill: string;
  castTimer: number;
  hitFlash: number;
  orbs: BattleOrb[];
  hits: number[];
  recoil: number;
  baseScale: number;
  charged: boolean;
  isBoss?: boolean;
  pool?: string[];
  lastSkill?: string | null;
}

export type SkillFxKind = 'blade' | 'megiddo' | 'flame' | 'thread';

export interface SkillFx {
  mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  kind: SkillFxKind;
  age: number;
  maxAge: number;
  startX?: number;
  targetX?: number;
}

export interface Particle {
  sprite: THREE.Sprite;
  vx: number;
  vy: number;
  gravity: number;
  age: number;
  maxAge: number;
  baseW: number;
  baseH: number;
  sign: boolean;
}

export interface FoodFx {
  color: string;
  amt: number;
  t: number;
  dur: number;
}

export interface Cosmetics {
  darkAura: boolean;
  magicRing: boolean;
  halo: boolean;
  crown: boolean;
  prism: boolean;
}

export interface RpgPrefs {
  meadow?: boolean;
  battle?: boolean;
  cosmetics?: Partial<Cosmetics>;
}

export interface StartBattleOptions {
  mode?: string;
  effort?: string;
  unlockedSkills?: string[];
  monster?: string;
  skill?: string;
}

export interface SetStateOptions {
  effort?: string;
  effect?: string | null;
  duration?: number;
}

export interface IdleEvent {
  type: string;
  skill?: string;
}

export interface CamRig {
  px: number;
  py: number;
  pz: number;
  lx: number;
  ly: number;
  roll: number;
  fov: number;
}

export interface CamKickState {
  x: number;
  y: number;
  z: number;
  roll: number;
  shake: number;
}

export interface CamKickDelta {
  x?: number;
  y?: number;
  z?: number;
  roll?: number;
  shake?: number;
}

export interface CastTarget {
  from: THREE.Vector3;
  to: THREE.Vector3;
  groundY: number;
}

export interface IntroState {
  t: number;
}

export interface MonsterSpec {
  load: () => Promise<string>;
  height: number;
  tier: 'normal' | 'heavy' | 'boss';
  name: string;
  x: number;
  tint?: number;
  clip?: boolean;
}

export interface ImpactSpec {
  color: number;
  color2: number;
  power: number;
  sparks: number;
  drops?: boolean;
  ground?: boolean;
  groundY?: number;
  smoke?: boolean;
}
