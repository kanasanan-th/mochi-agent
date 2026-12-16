import * as THREE from 'three';
import { DISK_FRAG, GLOW_FRAG, HOLE_FRAG } from '../shaders';
import { Particles } from '../particles';
import { rand, smooth } from '../math';
import type { BlackHoleOptions, VfxContext } from '../types';

interface Debris {
  ang: number;
  rad: number;
  spd: number;
  warm: boolean;
}

export function blackHole(ctx: VfxContext, at: THREE.Vector3, { duration = 1.9 }: BlackHoleOptions = {}): void {
  const size = 2.3;
  const hole = ctx.billboard(ctx.mat(HOLE_FRAG, { uOpen: { value: 0 }, uOpacity: { value: 1 } }, false), size, size, 6);
  const disk = ctx.billboard(
    ctx.mat(DISK_FRAG, { uTime: { value: 0 }, uOpen: { value: 0 }, uOpacity: { value: 1 } }),
    size,
    size,
    7
  );
  const glow = ctx.billboard(
    ctx.mat(GLOW_FRAG, {
      uColor: { value: new THREE.Color(0x7a3cff) },
      uOpacity: { value: 0.0 },
      uPower: { value: 2.2 }
    }),
    3.4,
    3.4,
    5
  );
  const flash = ctx.billboard(
    ctx.mat(GLOW_FRAG, {
      uColor: { value: new THREE.Color(0xe6d2ff) },
      uOpacity: { value: 0 },
      uPower: { value: 1.4 }
    }),
    1,
    1,
    8
  );
  const dust = new Particles(ctx.scene, ctx.view, { max: 260 });
  const bodies: Debris[] = [];
  for (let i = 0; i < 26; i++)
    bodies.push({ ang: rand(0, Math.PI * 2), rad: rand(0.5, 1.15), spd: rand(0.8, 1.6), warm: Math.random() < 0.45 });
  const centre = at.clone();
  let burst = false;
  ctx.add({
    update: (dt, age) => {
      const k = age / duration;
      const open = smooth(0, 0.22, k) * (1 - smooth(0.86, 1.0, k));
      const spin = 0.55 + 0.45 * open;
      for (const m of [hole, disk, glow, flash]) {
        m.position.copy(centre);
        ctx.face(m);
      }
      const sc = 0.15 + 0.85 * smooth(0, 0.26, k) - 0.8 * smooth(0.86, 1.0, k);
      hole.scale.setScalar(Math.max(0.001, sc));
      disk.scale.setScalar(Math.max(0.001, sc));
      glow.scale.setScalar(Math.max(0.001, sc * (1 + Math.sin(age * 9) * 0.04)));
      hole.material.uniforms.uOpen.value = open;
      disk.material.uniforms.uOpen.value = open;
      disk.material.uniforms.uTime.value = age * spin;
      glow.material.uniforms.uOpacity.value = open * 0.6;
      // Debris spirals in toward the horizon and leaves streaks behind.
      for (const b of bodies) {
        const w = b.spd * (1.8 / (b.rad + 0.15));
        b.ang += w * dt * (0.7 + open);
        b.rad -= dt * (0.28 + 0.4 * (1.2 - b.rad)) * open;
        if (b.rad < 0.14 || k > 0.88) {
          b.rad = rand(0.8, 1.2) * (k > 0.88 ? 0.5 : 1);
          b.ang = rand(0, Math.PI * 2);
        }
        if (open < 0.3) continue;
        const px = centre.x + Math.cos(b.ang) * b.rad * sc * 1.05;
        const py = centre.y + Math.sin(b.ang) * b.rad * sc * 0.36;
        dust.emit({
          pos: new THREE.Vector3(px, py, centre.z + 0.05),
          vel: [0, 0, 0],
          life: 0.32,
          size: 0.05 * (0.6 + b.rad),
          sizeEnd: 0.006,
          color: b.warm ? [1, 0.6, 0.2] : [0.72, 0.5, 1],
          colorEnd: [0.3, 0.1, 0.6],
          alpha: 0.9
        });
      }
      // Final collapse: a bright pinch and an outward burst.
      const cp = smooth(0.9, 1.0, k);
      flash.scale.setScalar(0.3 + cp * 2.2);
      flash.material.uniforms.uOpacity.value = cp * (1 - smooth(0.985, 1.0, k)) * 1.1;
      if (k > 0.9 && !burst) {
        burst = true;
        ctx.impact(centre, { color: 0xa96bff, color2: 0xffffff, power: 1.7, sparks: 30, smoke: false });
      }
      dust.update(dt);
      return k < 1 || dust.alive;
    },
    dispose: () => {
      dust.dispose();
      for (const m of [hole, disk, glow, flash]) {
        ctx.scene.remove(m);
        m.geometry.dispose();
        m.material.dispose();
      }
    }
  });
}
