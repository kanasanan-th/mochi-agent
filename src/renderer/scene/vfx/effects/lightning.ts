import * as THREE from 'three';
import { GLOW_FRAG } from '../shaders';
import { Particles } from '../particles';
import { rand, smooth } from '../math';
import { createBolt, jag } from './bolt';
import type { HitOptions, VfxContext } from '../types';

export function lightning(ctx: VfxContext, at: THREE.Vector3, { onHit }: HitOptions = {}): void {
  const top = new THREE.Vector3(at.x + rand(-0.35, 0.1), at.y + 1.35, at.z + 0.1);
  const main = createBolt(ctx, 0x7fb4ff, 0xffffff);
  const branches = [createBolt(ctx, 0x7fb4ff, 0xe9f2ff), createBolt(ctx, 0x7fb4ff, 0xe9f2ff)];
  const arcs = [
    createBolt(ctx, 0x9cc8ff, 0xffffff),
    createBolt(ctx, 0x9cc8ff, 0xffffff),
    createBolt(ctx, 0x9cc8ff, 0xffffff)
  ];
  const flash = ctx.billboard(
    ctx.mat(GLOW_FRAG, {
      uColor: { value: new THREE.Color(0x9cc4ff) },
      uOpacity: { value: 0 },
      uPower: { value: 0.7 }
    }),
    4.2,
    4.2,
    4
  );
  const sparks = new Particles(ctx.scene, ctx.view, { max: 80, hard: 0.6 });
  const dur = 0.55;
  let acc = 1;
  let struck = false;
  const target = at.clone();
  target.z += 0.1;
  ctx.add({
    update: (dt, age) => {
      const k = age / dur;
      acc += dt;
      if (acc > 0.04) {
        // re-roll the path ~25x/s so it flickers
        acc = 0;
        const pts = jag(top, target, 16, 0.2);
        main.set(pts, 0.13);
        branches.forEach((b, i) => {
          const s = pts[5 + i * 4];
          const e = s.clone().add(new THREE.Vector3(rand(-0.6, 0.6), -rand(0.3, 0.6), 0));
          b.set(jag(s, e, 6, 0.12), 0.075);
        });
        arcs.forEach((a) => {
          const s = target.clone().add(new THREE.Vector3(rand(-0.2, 0.2), rand(-0.3, 0.3), 0));
          const e = s.clone().add(new THREE.Vector3(rand(-0.4, 0.4), rand(-0.3, 0.3), 0));
          a.set(jag(s, e, 5, 0.07), 0.055);
        });
      }
      // Two strikes: a precursor flicker, then the main hit.
      const env = k < 0.12 ? 0.45 + 0.4 * Math.sin(age * 90) : k < 0.2 ? 0.1 : 1 - smooth(0.35, 1, k);
      main.mesh.material.uniforms.uOpacity.value = Math.max(0, env) * (1.0 + Math.random() * 0.4);
      branches.forEach((b) => {
        b.mesh.material.uniforms.uOpacity.value = Math.max(0, env) * 0.7;
      });
      arcs.forEach((a) => {
        a.mesh.material.uniforms.uOpacity.value = k > 0.2 ? Math.max(0, env) * (Math.random() < 0.6 ? 1 : 0) : 0;
      });
      flash.position.copy(target);
      ctx.face(flash);
      flash.material.uniforms.uOpacity.value = k > 0.2 ? (1 - smooth(0.2, 0.55, k)) * 0.45 : 0;
      if (k > 0.2 && !struck) {
        struck = true;
        ctx.impact(at, {
          color: 0x7fb4ff,
          color2: 0xffffff,
          power: 1.2,
          sparks: 26,
          ground: true,
          groundY: at.y - 0.34
        });
        onHit?.();
      }
      sparks.update(dt);
      return k < 1 || sparks.alive;
    },
    dispose: () => {
      sparks.dispose();
      for (const m of [main.mesh, ...branches.map((b) => b.mesh), ...arcs.map((x) => x.mesh), flash]) {
        ctx.scene.remove(m);
        m.geometry.dispose();
        m.material.dispose();
      }
    }
  });
}
