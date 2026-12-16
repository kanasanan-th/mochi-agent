import * as THREE from 'three';
import { BATTLE_DISTANCE, IDLE_DISTANCE, MONSTER_X } from './constants';
import type { BattleState } from '../../types/scene.types';

/* What the camera director reads from the scene each frame. */
export interface CameraInput {
  strollX: number;
  effort: string;
  state: string;
  sleeping: boolean;
  isSpeaking: boolean;
  eatT: number;
  magicShowT: number;
  battle: BattleState;
  monsterVisible: boolean;
  monsterX: number | undefined;
  skillFxCount: number;
}

/* Target framing the rig eases toward. */
export interface CameraShot {
  px: number;
  py: number;
  pz: number;
  lx: number;
  ly: number;
  roll: number;
  fov: number;
  rate: number;
  jitter: number;
}

/* Every behaviour gets its own framing; moments of impact add kicks elsewhere. */
export function computeCameraShot(i: CameraInput, t: number): CameraShot {
  let px = Math.sin(t * 0.2) * 0.12 + i.strollX * 0.35;
  let py = 1.12 + Math.sin(t * 0.27) * 0.04;
  let pz = 7.2 + Math.sin(t * 0.15) * 0.1;
  let lx = i.strollX * 0.5,
    ly = 0.1;
  let roll = 0,
    fov = 30,
    rate = 3.2,
    jitter = 0;

  const high = i.effort === 'high';
  const b = i.battle;
  if (b.active && i.monsterVisible) {
    // Establishing wide: pull back far enough to hold both fighters.
    const boss = b.isBoss;
    px = 0.15 + Math.sin(t * 0.35) * 0.22;
    pz = boss ? 10.8 : 7.8;
    py = boss ? 1.9 : 1.5; // high enough to see the forest floor
    lx = 0.18;
    ly = boss ? 0.95 : 0.6;
    fov = 32;
    rate = 2.6;
    // Wind-up: tighten onto the slime just before it casts.
    const windup = THREE.MathUtils.clamp(1 - b.castTimer / 0.45, 0, 1);
    if (b.castTimer < 0.45 && !b.hits.length) {
      pz -= 1.3 * windup;
      px -= 0.5 * windup;
      lx = THREE.MathUtils.lerp(lx, i.strollX + 0.2, windup);
      ly = THREE.MathUtils.lerp(ly, 0.3, windup);
      rate = 6;
    }
    // Follow a skill in flight toward the target.
    if (i.skillFxCount) {
      lx = THREE.MathUtils.lerp(lx, (i.monsterX ?? MONSTER_X) * 0.7, 0.6);
      roll = Math.sin(t * 2.0) * 0.01 - 0.02;
      rate = 5;
    }
    if (b.recoil > 0.05) jitter = 0.5 * b.recoil;
  } else if (i.magicShowT >= 0) {
    // Magic practice: rise with the slime, hold, then pull back on the burst.
    const u = Math.min(1, i.magicShowT / 2.2);
    const rise = Math.sin(Math.min(1, u / 0.45) * Math.PI * 0.5);
    pz = 7.2 - 1.1 * rise;
    py = 1.12 - 0.5 * rise + 0.5 * u;
    ly = 0.1 + 0.45 * u;
    px = i.strollX * 0.35 + Math.sin(u * Math.PI) * 0.35;
    roll = Math.sin(u * Math.PI * 2) * 0.025;
    rate = 4.5;
  } else if (i.sleeping) {
    pz = 6.2 + Math.sin(t * 0.5) * 0.08;
    py = 0.78;
    ly = 0.0;
    rate = 1.4;
  } else if (i.state === 'thinking') {
    if (high) {
      pz = 6.0 - Math.sin(t * 0.5) * 0.12;
      py = 1.0;
      fov = 28;
      jitter = 0.12;
      rate = 2.2;
    } else {
      px = Math.sin(t * 0.45) * 0.3;
      pz = 6.7;
      py = 1.15;
      rate = 2.0;
    }
    lx = px * 0.3;
  } else if (i.state === 'excited') {
    pz = 6.3;
    py = 0.95;
    roll = Math.sin(t * 9) * 0.012;
    fov = 31;
    rate = 7;
  } else if (i.state === 'happy') {
    pz = 6.7;
    py = 1.0;
    roll = Math.sin(t * 2.2) * 0.02;
    rate = 5;
  } else if (i.state === 'error') {
    pz = 6.5;
    py = 0.6;
    ly = 0.0;
    roll = 0.07;
    jitter = 0.16;
    rate = 6;
  } else if (i.state === 'confused') {
    pz = 6.8;
    roll = Math.sin(t * 1.2) * 0.06;
    px = Math.sin(t * 0.9) * 0.1;
  } else if (i.state === 'dragging') {
    pz = 7.9;
    px = i.strollX * 0.6;
    fov = 32;
    rate = 4;
  } else if (i.eatT >= 0) {
    pz = 5.9;
    py = 0.75;
    ly = 0.0;
    rate = 4;
  } else if (i.isSpeaking) {
    pz = 6.8;
    py = 1.08;
    rate = 2.5;
  }

  /* Keep the slime close to the same size on screen whether it idles or fights: the idle shots pull back a little,
     the battle shot moves in a little (the fighters still fit in the frame; the boss shot is already tight). */
  pz *= b.active && i.monsterVisible ? (b.isBoss ? 1 : BATTLE_DISTANCE) : IDLE_DISTANCE;

  return { px, py, pz, lx, ly, roll, fov, rate, jitter };
}
