import * as THREE from 'three';
import { GLOW_FRAG, RING_FRAG } from '../shaders';
import { Particles } from '../particles';
import { clamp01, hex, rand } from '../math';
import type { Billboard, ImpactOptions, VfxContext } from '../types';

/** Shared hit burst: flash, shock ring, sparks, smoke. */
export function impact(
  ctx: VfxContext,
  at: THREE.Vector3,
  {
    color = 0xffb060,
    color2 = 0xffffff,
    power = 1,
    sparks = 22,
    smoke = false,
    ground = false,
    groundY = 0,
    drops = false
  }: ImpactOptions = {}
): void {
  const c1 = hex(color);
  const c2 = hex(color2);
  const parts = new Particles(ctx.scene, ctx.view, { max: 90, additive: !drops, hard: 0.5 });
  const smokeP = smoke ? new Particles(ctx.scene, ctx.view, { max: 30, additive: false }) : null;
  for (let i = 0; i < sparks * power; i++) {
    const a = rand(0, Math.PI * 2);
    const e = rand(0.6, 2.6) * (0.7 + 0.5 * power);
    parts.emit({
      pos: at,
      vel: [Math.cos(a) * e, Math.abs(Math.sin(a)) * e * 0.9 + rand(0, 1), rand(-0.6, 0.6)],
      life: rand(0.35, 0.8),
      size: rand(0.03, 0.07) * (drops ? 1.4 : 1),
      sizeEnd: 0.005,
      color: c2,
      colorEnd: c1,
      gravity: drops ? -5.5 : -3.2,
      drag: 1.1
    });
  }
  if (smokeP) {
    for (let i = 0; i < 8 * power; i++) {
      smokeP.emit({
        pos: at.clone().add(new THREE.Vector3(rand(-0.1, 0.1), rand(-0.05, 0.1), rand(-0.05, 0.1))),
        vel: [rand(-0.5, 0.5), rand(0.2, 0.9), rand(-0.2, 0.2)],
        life: rand(0.7, 1.3),
        size: rand(0.18, 0.3) * power,
        sizeEnd: rand(0.45, 0.7) * power,
        color: [0.16, 0.13, 0.12],
        colorEnd: [0.05, 0.05, 0.05],
        alpha: 0.55,
        drag: 1.2
      });
    }
  }
  const flash = ctx.billboard(
    ctx.mat(GLOW_FRAG, {
      uColor: { value: new THREE.Color(color) },
      uOpacity: { value: 1 },
      uPower: { value: 1.6 }
    }),
    1,
    1
  );
  flash.position.copy(at);
  const ring = ctx.billboard(
    ctx.mat(RING_FRAG, {
      uColor: { value: new THREE.Color(color) },
      uOpacity: { value: 1 },
      uProgress: { value: 0 }
    }),
    1,
    1
  );
  ring.position.copy(at);
  let gring: Billboard | null = null;
  if (ground) {
    gring = ctx.billboard(
      ctx.mat(
        RING_FRAG,
        { uColor: { value: new THREE.Color(color) }, uOpacity: { value: 1 }, uProgress: { value: 0 } },
        true,
        true
      ),
      1,
      1,
      5
    );
    gring.rotation.x = -Math.PI / 2;
    gring.position.set(at.x, groundY + 0.05, at.z);
  }
  const dur = 0.7;
  ctx.add({
    update: (dt, age) => {
      const k = age / dur;
      parts.update(dt);
      smokeP?.update(dt);
      ctx.face(flash);
      ctx.face(ring);
      const fk = clamp01(age / 0.22);
      flash.scale.setScalar((0.45 + fk * 1.4) * power);
      flash.material.uniforms.uOpacity.value = (1 - fk) * 1.2;
      flash.visible = fk < 1;
      const rk = clamp01(age / 0.5);
      ring.scale.setScalar((0.35 + rk * 1.7) * power);
      ring.material.uniforms.uProgress.value = rk;
      ring.material.uniforms.uOpacity.value = (1 - rk) * 0.9;
      if (gring) {
        gring.scale.setScalar((0.4 + rk * 3.0) * power);
        gring.material.uniforms.uProgress.value = rk;
        gring.material.uniforms.uOpacity.value = (1 - rk) * 0.8;
      }
      return k < 1 || parts.alive || (smokeP !== null && smokeP.alive);
    },
    dispose: () => {
      parts.dispose();
      smokeP?.dispose();
      for (const m of [flash, ring, gring]) {
        if (!m) continue;
        ctx.scene.remove(m);
        m.geometry.dispose();
        m.material.dispose();
      }
    }
  });
}
