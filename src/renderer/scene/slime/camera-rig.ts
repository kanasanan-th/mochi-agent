import { computeCameraShot } from './camera';
import type { CamKickDelta } from '../../types/scene.types';
import type { SlimeScene } from '../slime3d';

// Stop rendering while the window is hidden (tray/background mode).
// -------------------------------------------------------------------------
// Camera work: every behaviour gets its own framing, and moments of impact
// add kicks. The rig eases toward a target each frame, so cuts never snap.
// -------------------------------------------------------------------------
export function _camKick(slime: SlimeScene, { z = 0, x = 0, y = 0, roll = 0, shake = 0 }: CamKickDelta = {}) {
  const k = slime.camKickState;
  k.z += z;
  k.x += x;
  k.y += y;
  k.roll += roll;
  k.shake = Math.min(1.2, k.shake + shake);
}

export function _updateCamera(slime: SlimeScene, dt: number, t: number) {
  const k = slime.camKickState;
  const T = slime.camTarget;
  const shot = computeCameraShot(
    {
      strollX: slime.strollX,
      effort: slime.effort,
      state: slime.state,
      sleeping: slime.sleeping,
      isSpeaking: slime.isSpeaking,
      eatT: slime.eatT,
      magicShowT: slime.magicShowT,
      battle: slime.battle,
      monsterVisible: slime.monster.visible,
      monsterX: slime.monsterX,
      skillFxCount: slime.skillFx.length
    },
    t
  );
  const { rate, jitter } = shot;
  T.px = shot.px;
  T.py = shot.py;
  T.pz = shot.pz;
  T.lx = shot.lx;
  T.ly = shot.ly;
  T.roll = shot.roll;
  T.fov = shot.fov;
  const a = 1 - Math.exp(-rate * dt);
  const c = slime.camCur;
  c.px += (T.px - c.px) * a;
  c.py += (T.py - c.py) * a;
  c.pz += (T.pz - c.pz) * a;
  c.lx += (T.lx - c.lx) * a;
  c.ly += (T.ly - c.ly) * a;
  c.roll += (T.roll - c.roll) * a;
  c.fov += (T.fov - c.fov) * a;

  // Kicks decay quickly; shake is a sum of incommensurate sines (handheld feel).
  const decay = Math.exp(-6.5 * dt);
  k.z *= decay;
  k.x *= decay;
  k.y *= decay;
  k.roll *= decay;
  k.shake *= Math.exp(-4.2 * dt);
  const sh = Math.max(k.shake, jitter);
  const shx = (Math.sin(t * 43) + Math.sin(t * 27.3 + 1.7)) * 0.5 * 0.05 * sh;
  const shy = (Math.sin(t * 37 + 0.6) + Math.sin(t * 21.1)) * 0.5 * 0.05 * sh;

  slime.camera.position.set(c.px + k.x + shx, c.py + k.y + shy, c.pz + k.z);
  slime.camera.lookAt(c.lx, c.ly, 0);
  slime.camera.rotateZ(c.roll + k.roll + shx * 0.1);
  if (Math.abs(slime.camera.fov - c.fov) > 0.01) {
    slime.camera.fov = c.fov;
    slime.camera.updateProjectionMatrix();
  }
}
