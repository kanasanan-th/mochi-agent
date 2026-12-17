import * as THREE from 'three';
import type { SlimeScene } from '../slime3d';

export function emitParticles(slime: SlimeScene, type = 'sparkles', count = 6) {
  if (!type || type === 'none') return;

  if (type === 'runes') {
    slime.runePulse = 1;
    return;
  }

  const sprite = slime.sprites[type];
  if (!sprite) return;
  if (slime.particles.length > 48) return;

  const isSign = type === 'exclaim' || type === 'question';

  for (let i = 0; i < count; i++) {
    const mat = new THREE.SpriteMaterial({ map: sprite.tex, transparent: true, depthTest: false });
    const s = new THREE.Sprite(mat);

    let size = 0.034 * sprite.pixels;
    let x;
    let y;
    let vx;
    let vy;
    let maxAge;
    let gravity;

    if (type === 'zzz') {
      size = 0.04 * sprite.pixels * (0.8 + Math.random() * 0.4);
      x = 0.42 + Math.random() * 0.12;
      y = 0.85;
      vx = 0.16;
      vy = 0.2;
      maxAge = 2.4;
      gravity = 0;
    } else if (type === 'file') {
      // A file flying into the mouth.
      size = 0.05 * sprite.pixels;
      x = 1.1;
      y = 1.05;
      vx = -2.4;
      vy = -1.55;
      maxAge = 0.46;
      gravity = 0;
    } else if (isSign) {
      size = 0.05 * sprite.pixels;
      x = (Math.random() - 0.5) * 0.2;
      y = 1.15;
      vx = 0;
      vy = 0.25;
      maxAge = 1.5;
      gravity = 0;
    } else {
      const ang = Math.PI * (0.12 + Math.random() * 0.76);
      const r = 0.7 + Math.random() * 0.5;
      x = Math.cos(ang) * r;
      y = 0.1 + Math.sin(ang) * r * 0.75;
      vx = Math.cos(ang) * (0.15 + Math.random() * 0.3);
      vy = 0.25 + Math.random() * 0.45;
      maxAge = 0.9 + Math.random() * 0.7;
      gravity = type === 'bubbles' ? 0.05 : -0.18;
      size *= 0.8 + Math.random() * 0.5;
    }

    s.position.set(x + slime.strollX, y, 0.8);
    s.scale.set(size * sprite.aspect, size, 1);
    s.renderOrder = 6;
    slime.scene.add(s);
    slime.particles.push({
      sprite: s,
      vx,
      vy,
      gravity,
      age: 0,
      maxAge,
      baseW: size * sprite.aspect,
      baseH: size,
      sign: isSign
    });
  }
}

export function _updateParticles(slime: SlimeScene, dt: number) {
  // Particles -------------------------------------------------------------------
  for (let i = slime.particles.length - 1; i >= 0; i--) {
    const q = slime.particles[i];
    q.age += dt;
    if (q.age >= q.maxAge) {
      slime.scene.remove(q.sprite);
      q.sprite.material.dispose();
      slime.particles.splice(i, 1);
      continue;
    }
    q.vy += q.gravity * dt;
    q.sprite.position.x += q.vx * dt;
    q.sprite.position.y += q.vy * dt;

    const life = 1 - q.age / q.maxAge;
    let alpha = Math.min(1, life * 2.2);
    if (q.sign) alpha = Math.min(1, q.age * 8, life * 2.5);
    // Fade out before reaching the edge of the canvas.
    const ex = Math.max(0, 1 - Math.max(0, Math.abs(q.sprite.position.x) - 1.1) / 0.4);
    const ey = Math.max(0, 1 - Math.max(0, q.sprite.position.y - 1.15) / 0.4);
    q.sprite.material.opacity = alpha * ex * ey;
    const pop = q.sign ? Math.min(1, q.age * 6) : 0.7 + life * 0.3;
    q.sprite.scale.set(q.baseW * pop, q.baseH * pop, 1);
  }
}
