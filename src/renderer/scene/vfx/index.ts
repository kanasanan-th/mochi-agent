import * as THREE from 'three';
import { QUAD_VERT } from './shaders';
import { blackHole } from './effects/black-hole';
import { fireball } from './effects/fireball';
import { iceShards } from './effects/ice-shards';
import { impact } from './effects/impact';
import { lightning } from './effects/lightning';
import { slimeBullet } from './effects/slime-bullet';
import type {
  ActiveEffect,
  BlackHoleOptions,
  Billboard,
  Effect,
  HitOptions,
  ImpactOptions,
  Timer,
  VfxContext,
  ViewUniforms
} from './types';

// ---------------------------------------------------------------------------
/* Battle VFX. Everything here is procedural (shaders + particles), billboarded
   toward the camera, and owns its own lifetime: call update(dt) every frame. */
//
/*   fireball      flaming projectile with an ember trail and an explosion
     slime_bullet  wobbling gel bullet that splats and drips
     black_hole    accretion disk that pulls debris in, then collapses
     lightning     jagged sky strike with branches and a screen flash
     ice_shards    volley of ice spears that shatter into frost
     impact        shared hit burst (flash, shock ring, sparks, smoke) */
// ---------------------------------------------------------------------------

export type { BlackHoleOptions, HitOptions, ImpactOptions, VfxSkill } from './types';

export class VfxSystem {
  scene: THREE.Object3D;
  list: ActiveEffect[] = [];
  timers: Timer[] = [];
  camera: THREE.Camera | null = null;
  view: ViewUniforms = { uHeight: { value: 300 } };
  t = 0;
  private readonly ctx: VfxContext;

  constructor(scene: THREE.Object3D) {
    this.scene = scene;
    this.ctx = {
      scene,
      view: this.view,
      add: (fx) => this._add(fx),
      billboard: (material, w, h, order) => this._billboard(material, w, h, order),
      face: (mesh) => this._face(mesh),
      mat: (frag, uniforms, additive, depthTest) => this._mat(frag, uniforms, additive, depthTest),
      impact: (at, opts) => this.impact(at, opts)
    };
  }

  setView(camera: THREE.Camera, heightPx?: number): void {
    this.camera = camera;
    this.view.uHeight.value = heightPx || 300;
  }

  schedule(delay: number, fn: () => void): void {
    this.timers.push({ left: delay, fn });
  }

  update(dt: number): void {
    this.t += dt;
    for (let i = this.timers.length - 1; i >= 0; i--) {
      const tm = this.timers[i];
      tm.left -= dt;
      if (tm.left <= 0) {
        this.timers.splice(i, 1);
        tm.fn();
      }
    }
    for (let i = this.list.length - 1; i >= 0; i--) {
      const fx = this.list[i];
      fx.age += dt;
      const alive = fx.update(dt, fx.age);
      if (alive === false) {
        fx.dispose();
        this.list.splice(i, 1);
      }
    }
  }

  clear(): void {
    this.timers.length = 0;
    for (const fx of this.list) fx.dispose();
    this.list.length = 0;
  }

  dispose(): void {
    this.clear();
  }

  get busy(): boolean {
    return this.list.length > 0;
  }

  // -- helpers ---------------------------------------------------------------

  private _add(fx: Effect): ActiveEffect {
    const active: ActiveEffect = Object.assign(fx, { age: 0 });
    this.list.push(active);
    return active;
  }

  private _billboard(material: THREE.ShaderMaterial, w: number, h: number, order = 6): Billboard {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), material);
    m.renderOrder = order;
    this.scene.add(m);
    return m;
  }

  private _face(mesh: THREE.Object3D): void {
    if (this.camera) mesh.quaternion.copy(this.camera.quaternion);
  }

  private _mat(
    frag: string,
    uniforms: Record<string, THREE.IUniform>,
    additive = true,
    depthTest = false
  ): THREE.ShaderMaterial {
    return new THREE.ShaderMaterial({
      uniforms,
      vertexShader: QUAD_VERT,
      fragmentShader: frag,
      transparent: true,
      depthWrite: false,
      depthTest,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending
    });
  }

  // -- shared hit burst -------------------------------------------------------

  impact(at: THREE.Vector3, opts: ImpactOptions = {}): void {
    impact(this.ctx, at, opts);
  }

  // -- skills -----------------------------------------------------------------

  fireball(from: THREE.Vector3, to: THREE.Vector3, opts: HitOptions = {}): void {
    fireball(this.ctx, from, to, opts);
  }

  slimeBullet(from: THREE.Vector3, to: THREE.Vector3, opts: HitOptions = {}): void {
    slimeBullet(this.ctx, from, to, opts);
  }

  blackHole(at: THREE.Vector3, opts: BlackHoleOptions = {}): void {
    blackHole(this.ctx, at, opts);
  }

  lightning(at: THREE.Vector3, opts: HitOptions = {}): void {
    lightning(this.ctx, at, opts);
  }

  iceShards(from: THREE.Vector3, to: THREE.Vector3, opts: HitOptions = {}): void {
    iceShards(this.ctx, from, to, opts);
  }
}
