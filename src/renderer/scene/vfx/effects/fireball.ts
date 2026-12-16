import * as THREE from 'three';
import { FIRE_FRAG, GLOW_FRAG } from '../shaders';
import { Particles } from '../particles';
import { clamp01, rand, smooth } from '../math';
import type { HitOptions, VfxContext } from '../types';

export function fireball(ctx: VfxContext, from: THREE.Vector3, to: THREE.Vector3, { onHit }: HitOptions = {}): void {
  const T = 0.58;
  const core = ctx.billboard(ctx.mat(FIRE_FRAG, { uTime: { value: 0 }, uOpacity: { value: 1 } }, false), 2.9, 1.9);
  const halo = ctx.billboard(
    ctx.mat(GLOW_FRAG, {
      uColor: { value: new THREE.Color(0xff5a0a) },
      uOpacity: { value: 0.28 },
      uPower: { value: 2.0 }
    }),
    1.6,
    1.6,
    5
  );
  const flame = new Particles(ctx.scene, ctx.view, { max: 140 });
  const smoke = new Particles(ctx.scene, ctx.view, { max: 60, additive: false });
  const pos = from.clone();
  let hit = false;
  ctx.add({
    update: (dt, age) => {
      const k = clamp01(age / T);
      if (k < 1) {
        const e = k * k * 0.55 + k * 0.45;
        pos.lerpVectors(from, to, e);
        pos.y += Math.sin(Math.PI * k) * 0.28;
        const grow = smooth(0, 0.18, k);
        core.visible = halo.visible = true;
        core.scale.setScalar(grow);
        halo.scale.setScalar(grow * (1 + Math.sin(age * 40) * 0.06));
        core.position.copy(pos).add(new THREE.Vector3(-0.4 * grow, 0, 0));
        core.renderOrder = 6.5;
        halo.position.copy(pos);
        ctx.face(core);
        ctx.face(halo);
        core.material.uniforms.uTime.value = age;
        for (let i = 0; i < 3; i++) {
          flame.emit({
            pos: pos.clone().add(new THREE.Vector3(rand(-0.28, 0), rand(-0.06, 0.06), rand(-0.04, 0.04))),
            vel: [rand(-1.2, -0.2), rand(0.1, 0.7), rand(-0.1, 0.1)],
            life: rand(0.25, 0.5),
            size: rand(0.1, 0.17),
            sizeEnd: 0.02,
            color: [1, 0.5, 0.1],
            colorEnd: [0.55, 0.05, 0.0],
            alpha: 0.7,
            drag: 1.5
          });
        }
        if (Math.random() < 0.7) {
          flame.emit({
            pos,
            vel: [rand(-1.5, -0.4), rand(-0.2, 1.1), rand(-0.4, 0.4)],
            life: rand(0.5, 0.9),
            size: 0.035,
            sizeEnd: 0.005,
            color: [1, 0.85, 0.4],
            gravity: -0.8,
            drag: 0.6
          });
        }
        if (Math.random() < 0.45) {
          smoke.emit({
            pos: pos.clone().add(new THREE.Vector3(-0.2, 0.04, 0)),
            vel: [rand(-0.4, 0), rand(0.2, 0.6), 0],
            life: rand(0.6, 1.0),
            size: 0.1,
            sizeEnd: 0.32,
            color: [0.2, 0.15, 0.13],
            colorEnd: [0.06, 0.06, 0.06],
            alpha: 0.4,
            drag: 1
          });
        }
      } else if (!hit) {
        hit = true;
        core.visible = halo.visible = false;
        ctx.impact(to, {
          color: 0xff7a1a,
          color2: 0xfff1b0,
          power: 1.5,
          sparks: 26,
          smoke: true,
          ground: true,
          groundY: to.y - 0.34
        });
        for (let i = 0; i < 34; i++) {
          const a = rand(0, Math.PI * 2);
          flame.emit({
            pos: to,
            vel: [Math.cos(a) * rand(0.4, 2.0), rand(0.2, 2.2), Math.sin(a) * 0.5],
            life: rand(0.45, 0.95),
            size: rand(0.2, 0.36),
            sizeEnd: 0.02,
            color: [1, 0.6, 0.15],
            colorEnd: [0.5, 0.05, 0],
            alpha: 0.9,
            drag: 1.4
          });
        }
        onHit?.();
      }
      flame.update(dt);
      smoke.update(dt);
      return k < 1 || flame.alive || smoke.alive;
    },
    dispose: () => {
      flame.dispose();
      smoke.dispose();
      for (const m of [core, halo]) {
        ctx.scene.remove(m);
        m.geometry.dispose();
        m.material.dispose();
      }
    }
  });
}
