import * as THREE from 'three';
import { PARTICLE_FRAG, PARTICLE_VERT } from './shaders';
import type { EmitOptions, ParticleOptions, ParticleState, ViewUniforms } from './types';

export class Particles {
  private readonly scene: THREE.Object3D;
  private readonly max: number;
  private readonly pos: Float32Array;
  private readonly col: Float32Array;
  private readonly size: Float32Array;
  private readonly alpha: Float32Array;
  private readonly p: ParticleState[] = []; // CPU state
  private readonly points: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;

  constructor(
    scene: THREE.Object3D,
    view: ViewUniforms,
    { max = 160, additive = true, hard = 0 }: ParticleOptions = {}
  ) {
    this.scene = scene;
    this.max = max;
    this.pos = new Float32Array(max * 3);
    this.col = new Float32Array(max * 3);
    this.size = new Float32Array(max);
    this.alpha = new Float32Array(max);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('aColor', new THREE.BufferAttribute(this.col, 3));
    g.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1));
    g.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1));
    g.setDrawRange(0, 0);
    this.points = new THREE.Points(
      g,
      new THREE.ShaderMaterial({
        uniforms: { uHeight: view.uHeight, uHard: { value: hard } },
        vertexShader: PARTICLE_VERT,
        fragmentShader: PARTICLE_FRAG,
        transparent: true,
        depthWrite: false,
        depthTest: false,
        blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending
      })
    );
    this.points.frustumCulled = false;
    this.points.renderOrder = 6;
    scene.add(this.points);
  }

  emit({
    pos,
    vel = [0, 0, 0],
    life = 0.6,
    size = 0.08,
    sizeEnd = 0,
    color = [1, 1, 1],
    colorEnd = null,
    alpha = 1,
    gravity = 0,
    drag = 0
  }: EmitOptions): void {
    if (this.p.length >= this.max) this.p.shift();
    this.p.push({
      x: pos.x,
      y: pos.y,
      z: pos.z,
      vx: vel[0],
      vy: vel[1],
      vz: vel[2],
      life,
      age: 0,
      size,
      sizeEnd,
      color,
      colorEnd: colorEnd || color,
      alpha,
      gravity,
      drag
    });
  }

  update(dt: number): void {
    let n = 0;
    for (let i = this.p.length - 1; i >= 0; i--) {
      const q = this.p[i];
      q.age += dt;
      if (q.age >= q.life) {
        this.p.splice(i, 1);
        continue;
      }
    }
    for (const q of this.p) {
      const k = q.age / q.life;
      q.vy += q.gravity * dt;
      const d = Math.exp(-q.drag * dt);
      q.vx *= d;
      q.vy *= d;
      q.vz *= d;
      q.x += q.vx * dt;
      q.y += q.vy * dt;
      q.z += q.vz * dt;
      this.pos[n * 3] = q.x;
      this.pos[n * 3 + 1] = q.y;
      this.pos[n * 3 + 2] = q.z;
      this.col[n * 3] = q.color[0] + (q.colorEnd[0] - q.color[0]) * k;
      this.col[n * 3 + 1] = q.color[1] + (q.colorEnd[1] - q.color[1]) * k;
      this.col[n * 3 + 2] = q.color[2] + (q.colorEnd[2] - q.color[2]) * k;
      this.size[n] = q.size + (q.sizeEnd - q.size) * k;
      this.alpha[n] = q.alpha * (1 - k) * Math.min(1, q.age * 18);
      n++;
    }
    const g = this.points.geometry;
    g.setDrawRange(0, n);
    for (const a of ['position', 'aColor', 'aSize', 'aAlpha']) g.attributes[a].needsUpdate = true;
  }

  get alive(): boolean {
    return this.p.length > 0;
  }

  dispose(): void {
    this.scene.remove(this.points);
    this.points.geometry.dispose();
    this.points.material.dispose();
  }
}
