import * as THREE from 'three';
import { ICE_FRAG, ICE_VERT } from '../shaders';
import { Particles } from '../particles';
import { rand, smooth } from '../math';
import type { HitOptions, VfxContext } from '../types';

interface Shard {
  m: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  start: THREE.Vector3;
  end: THREE.Vector3;
  delay: number;
  T: number;
  off: THREE.Vector3;
  angle: number;
  spin: number;
  done: boolean;
}

export function iceShards(ctx: VfxContext, from: THREE.Vector3, to: THREE.Vector3, { onHit }: HitOptions = {}): void {
  const N = 5;
  let geo: THREE.BufferGeometry = new THREE.ConeGeometry(0.07, 0.7, 6, 1);
  geo.rotateZ(-Math.PI / 2); // tip points +x
  geo = geo.toNonIndexed();
  geo.computeVertexNormals(); // faceted, like cut ice
  const mat = new THREE.ShaderMaterial({
    uniforms: { uOpacity: { value: 1 } },
    vertexShader: ICE_VERT,
    fragmentShader: ICE_FRAG,
    transparent: true,
    depthWrite: false
  });
  const mist = new Particles(ctx.scene, ctx.view, { max: 160 });
  const frost = new Particles(ctx.scene, ctx.view, { max: 120, additive: false, hard: 0.4 });
  const shards: Shard[] = [];
  for (let i = 0; i < N; i++) {
    const m = new THREE.Mesh(geo, mat);
    m.renderOrder = 6;
    m.visible = false;
    ctx.scene.add(m);
    const fan = i - (N - 1) / 2;
    const start = from.clone().add(new THREE.Vector3(rand(-0.05, 0.05), fan * 0.17 + 0.08, rand(-0.1, 0.1)));
    const end = to.clone().add(new THREE.Vector3(rand(-0.05, 0.05), fan * 0.06, rand(-0.08, 0.08)));
    m.rotation.order = 'ZYX';
    shards.push({
      m,
      start,
      end,
      delay: i * 0.07,
      T: rand(0.3, 0.38),
      off: end.clone().sub(to),
      angle: Math.atan2(end.y - start.y, end.x - start.x),
      spin: rand(-5, 5),
      done: false
    });
  }
  let hits = 0;
  ctx.add({
    update: (dt, age) => {
      let live = false;
      for (const s of shards) {
        const k = (age - s.delay) / s.T;
        if (k < 0) {
          live = true;
          continue;
        }
        if (k < 1) {
          live = true;
          s.m.visible = true;
          const p = new THREE.Vector3().lerpVectors(s.start, s.end, k * k * 0.5 + k * 0.5);
          s.m.position.copy(p);
          s.m.rotation.z = s.angle;
          s.m.rotation.x = age * s.spin;
          s.m.scale.setScalar(0.5 + 0.6 * smooth(0, 0.2, k));
          mist.emit({
            pos: p,
            vel: [rand(-0.5, 0), rand(-0.2, 0.3), 0],
            life: rand(0.25, 0.45),
            size: rand(0.05, 0.1),
            sizeEnd: 0.01,
            color: [0.8, 0.95, 1],
            colorEnd: [0.4, 0.7, 1],
            alpha: 0.8,
            drag: 1.2
          });
        } else if (!s.done) {
          s.done = true;
          s.m.visible = false;
          const p = to.clone().add(s.off);
          hits++;
          for (let i = 0; i < 9; i++) {
            const a = rand(0, Math.PI * 2);
            frost.emit({
              pos: p,
              vel: [Math.cos(a) * rand(0.4, 1.8) - 0.4, Math.abs(Math.sin(a)) * rand(0.3, 1.6), rand(-0.3, 0.3)],
              life: rand(0.4, 0.8),
              size: rand(0.03, 0.07),
              sizeEnd: 0.01,
              color: [0.85, 0.97, 1],
              colorEnd: [0.5, 0.8, 1],
              alpha: 0.95,
              gravity: -4,
              drag: 0.8
            });
          }
          if (hits === N) {
            ctx.impact(to, {
              color: 0x8fd8ff,
              color2: 0xffffff,
              power: 1.25,
              sparks: 24,
              ground: true,
              groundY: to.y - 0.34
            });
            for (let i = 0; i < 22; i++) {
              mist.emit({
                pos: to.clone().add(new THREE.Vector3(rand(-0.15, 0.15), rand(-0.3, 0.2), rand(-0.1, 0.2))),
                vel: [rand(-0.7, 0.7), rand(0, 0.5), rand(-0.2, 0.3)],
                life: rand(0.6, 1.2),
                size: rand(0.12, 0.24),
                sizeEnd: 0.4,
                color: [0.78, 0.94, 1],
                colorEnd: [0.55, 0.8, 1],
                alpha: 0.5,
                drag: 1.4
              });
            }
            onHit?.();
          }
        }
      }
      mist.update(dt);
      frost.update(dt);
      return live || mist.alive || frost.alive;
    },
    dispose: () => {
      mist.dispose();
      frost.dispose();
      for (const s of shards) ctx.scene.remove(s.m);
      geo.dispose();
      mat.dispose();
    }
  });
}
