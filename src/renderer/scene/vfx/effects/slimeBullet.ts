import * as THREE from 'three';
import { GEL_FRAG, GEL_VERT, SPLAT_FRAG } from '../shaders';
import { Particles } from '../particles';
import { clamp01, rand, smooth } from '../math';
import type { Billboard, HitOptions, VfxContext } from '../types';

export function slimeBullet(ctx: VfxContext, from: THREE.Vector3, to: THREE.Vector3, { onHit }: HitOptions = {}): void {
  const T = 0.5;
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uOpacity: { value: 1 } },
    vertexShader: GEL_VERT,
    fragmentShader: GEL_FRAG,
    transparent: true,
    depthWrite: false
  });
  const blob = new THREE.Mesh(new THREE.SphereGeometry(0.15, 32, 24), mat);
  blob.renderOrder = 6;
  ctx.scene.add(blob);
  const drops = new Particles(ctx.scene, ctx.view, { max: 120, additive: false, hard: 0.3 });
  const glint = new Particles(ctx.scene, ctx.view, { max: 40, additive: true });
  const pos = from.clone();
  let hit = false;
  let splat: Billboard | null = null;
  let splatAge = 0;
  ctx.add({
    update: (dt, age) => {
      const k = clamp01(age / T);
      mat.uniforms.uTime.value = age;
      if (k < 1) {
        const e = Math.pow(k, 1.35);
        pos.lerpVectors(from, to, e);
        pos.y += Math.sin(Math.PI * k) * 0.04;
        blob.position.copy(pos);
        blob.rotation.z = age * 9;
        const stretch = 1 + 0.1 * Math.sin(Math.PI * Math.min(1, k * 1.3));
        blob.scale.set(stretch, 1 / Math.sqrt(stretch), 1 / Math.sqrt(stretch));
        for (let i = 0; i < 2; i++) {
          drops.emit({
            pos: pos.clone().add(new THREE.Vector3(rand(-0.12, 0), rand(-0.06, 0.06), rand(-0.04, 0.04))),
            vel: [rand(-0.6, 0), rand(-0.2, 0.4), rand(-0.1, 0.1)],
            life: rand(0.35, 0.6),
            size: rand(0.035, 0.07),
            sizeEnd: 0.015,
            color: [0.4, 0.85, 0.97],
            colorEnd: [0.3, 0.7, 0.9],
            alpha: 0.85,
            gravity: -2.4,
            drag: 1.2
          });
        }
        if (Math.random() < 0.5)
          glint.emit({
            pos,
            vel: [rand(-0.4, 0.2), rand(-0.2, 0.4), 0],
            life: 0.3,
            size: 0.045,
            sizeEnd: 0,
            color: [0.8, 1, 1]
          });
      } else if (!hit) {
        hit = true;
        blob.visible = false;
        // Splat on the target, plus a spray of droplets.
        splat = ctx.billboard(
          ctx.mat(
            SPLAT_FRAG,
            {
              uColor: { value: new THREE.Color(0x5fd6f2) },
              uOpacity: { value: 1 },
              uProgress: { value: 0 },
              uSeed: { value: rand(0, 20) }
            },
            false
          ),
          0.8,
          0.8,
          7
        );
        splat.position.copy(to).add(new THREE.Vector3(-0.12, 0, 0.25));
        ctx.impact(to, { color: 0x6fe0ff, color2: 0xe6ffff, power: 0.9, sparks: 18, drops: true });
        for (let i = 0; i < 26; i++) {
          const a = rand(0, Math.PI * 2);
          const e = rand(0.5, 2.2);
          drops.emit({
            pos: to,
            vel: [Math.cos(a) * e - 0.5, Math.abs(Math.sin(a)) * e + 0.3, rand(-0.3, 0.5)],
            life: rand(0.5, 0.95),
            size: rand(0.04, 0.1),
            sizeEnd: 0.02,
            color: [0.45, 0.88, 0.98],
            colorEnd: [0.3, 0.7, 0.9],
            alpha: 0.9,
            gravity: -5,
            drag: 0.7
          });
        }
        onHit?.();
      }
      if (splat) {
        splatAge += dt;
        const sk = clamp01(splatAge / 0.14);
        const slide = clamp01(splatAge / 1.0);
        ctx.face(splat);
        const sz = 0.3 + 0.5 * (1 - Math.pow(1 - sk, 3));
        splat.scale.set(sz, sz * (1 + slide * 0.3), 1);
        splat.position.y -= dt * 0.12 * slide;
        splat.material.uniforms.uProgress.value = slide;
        splat.material.uniforms.uOpacity.value = 1 - smooth(0.45, 1.0, splatAge);
      }
      drops.update(dt);
      glint.update(dt);
      return k < 1 || splatAge < 1.0 || drops.alive;
    },
    dispose: () => {
      drops.dispose();
      glint.dispose();
      ctx.scene.remove(blob);
      blob.geometry.dispose();
      mat.dispose();
      if (splat) {
        ctx.scene.remove(splat);
        splat.geometry.dispose();
        splat.material.dispose();
      }
    }
  });
}
