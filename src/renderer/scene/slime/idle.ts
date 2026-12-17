import * as THREE from 'three';
import { FIDGET_DURATIONS } from './constants';
import { easeOutBack } from './math';
import type { SlimeScene } from '../slime3d';

// Plays a named fidget now (used by the sandbox and for testing).
export function forceFidget(slime: SlimeScene, type: string, opts: { skill?: string } = {}) {
  slime.finishBattle(false, true);
  slime.setState('idle');
  slime.sleeping = false;
  slime.practice = null;
  if (type === 'practice') {
    slime._startPractice(opts.skill);
    return;
  }
  if (type === 'magic') {
    slime.castIdleMagic();
    return;
  }
  slime._startFidget(type);
}

export function _startFidget(slime: SlimeScene, forced?: string) {
  const pool = ['stretch', 'bubbles', 'magic', 'wiggle', 'peek', 'hop2', 'sneeze'];
  if (slime.cursorStill > 2.5) pool.push('look', 'look');
  if (slime.idleFor > 20) pool.push('yawn', 'yawn');
  if (slime.meadowEnabled && !slime.battle.active && slime.idleSkills.length) pool.push('practice', 'practice');
  let type = forced || pool[Math.floor(Math.random() * pool.length)];
  if (!forced && slime.forcePractice && pool.includes('practice')) type = 'practice';
  if (type === 'practice') {
    slime.forcePractice = false;
    if (!slime._startPractice()) type = 'wiggle';
    else return;
  }
  if (type === 'magic') {
    slime.castIdleMagic();
    return;
  }
  const dur = FIDGET_DURATIONS[type] ?? 1.5;
  slime.fidget = { type, age: 0, dur, flag: false, flag2: false };
  if (type === 'bubbles') slime.emitParticles('bubbles', 3);
}

export function _startPractice(slime: SlimeScene, skill?: string): boolean {
  if (slime.battle.active || !slime.idleSkills.length) return false;
  const pick = skill || slime.idleSkills[Math.floor(Math.random() * slime.idleSkills.length)];
  const heavy = pick === 'black_hole' || pick === 'megiddo';
  slime.practice = { skill: pick, phase: 'walk', t: 0, casts: 0, maxCasts: heavy ? 1 : 2, wait: 1 };
  slime.herbVisible = false;
  for (const g of Object.values(slime.foods)) g.visible = false;
  slime.strollTimer = 99;
  slime.onIdleEvent?.({ type: 'practice', skill: pick });
  return true;
}

export function _endPractice(slime: SlimeScene) {
  slime.practice = null;
  slime.strollTimer = 2 + Math.random() * 2;
}

export function _updatePractice(slime: SlimeScene, dt: number, t: number) {
  const pr = slime.practice;
  // Dummy grows in and out like the arena does.
  const want = pr ? 1 : 0;
  slime.dummyS += (want - slime.dummyS) * Math.min(1, dt * 7);
  const sc = Math.max(0.001, easeOutBack(slime.dummyS));
  slime.dummy.visible = slime.dummyS > 0.02;
  slime.dummy.scale.setScalar(sc);
  slime.dummyHit = Math.max(0, slime.dummyHit - dt * 1.8);
  slime.dummy.rotation.z = Math.sin(t * 34) * 0.16 * slime.dummyHit;
  slime.dummy.userData.board.scale.setScalar(1 + slime.dummyHit * 0.12);
  if (!pr) return;
  if (slime.state !== 'idle' || slime.battle.active || slime.sleeping) {
    slime._endPractice();
    return;
  }
  pr.t += dt;
  slime.strollTimer = 99;
  const homeX = -0.55;
  if (pr.phase === 'walk') {
    slime.strollTarget = homeX;
    if (Math.abs(slime.strollX - homeX) < 0.12 && slime.hopY < 0.01) {
      pr.phase = 'aim';
      pr.t = 0;
      slime.runePulse = 1;
      slime.emitParticles('sparkles', 3);
    } else if (pr.t > 9) {
      slime._endPractice();
    }
  } else if (pr.phase === 'aim') {
    slime.strollTarget = slime.strollX;
    if (pr.t > 0.6) {
      const from = new THREE.Vector3(slime.strollX + 0.25, -0.3, 0.14);
      const to = new THREE.Vector3(0.88, -0.1, 0.12);
      const hits = slime._castAt(pr.skill, { from, to, groundY: -0.5 });
      slime.vfx.schedule(hits[0] ?? 0.3, () => {
        slime.dummyHit = 1;
      });
      slime._castKick(pr.skill);
      pr.wait = (hits[hits.length - 1] ?? 0.4) + (pr.skill === 'black_hole' ? 0.6 : 0.8);
      pr.phase = 'watch';
      pr.t = 0;
    }
  } else if (pr.phase === 'watch') {
    if (pr.t > pr.wait) {
      pr.casts += 1;
      if (pr.casts < pr.maxCasts) {
        pr.phase = 'aim';
        pr.t = 0;
      } else {
        pr.phase = 'cheer';
        pr.t = 0;
        slime._bounce(0.4, 2.8);
        slime.emitParticles('sparkles', 6);
      }
    }
  } else if (pr.phase === 'cheer' && pr.t > 1.1) {
    slime._endPractice();
  }
}

// Special idle behavior: Mochi levitates, spins arcane orbs & unleashes a magic pulse!
export function castIdleMagic(slime: SlimeScene) {
  slime._poke();
  if (slime.magicShowT >= 0) return; // already mid-cast: don't snap the lift back to 0
  slime.magicShowT = 0;
  slime.runePulse = 1;
  slime.rippleAmp = Math.max(slime.rippleAmp, 0.7);
  slime.onSkillCast?.('megiddo');
}

// Which skills the slime may practise on its own (the ones it has unlocked).
export function setIdleSkills(slime: SlimeScene, list: string[] | null | undefined) {
  slime.idleSkills = Array.isArray(list) && list.length ? list.slice() : ['water_blade'];
}

// Swallow a file, herb, or grass tuft: mouth opens, gulp, body bulges.
export function eat(slime: SlimeScene, particle = 'file') {
  slime._poke();
  slime.eatT = 0;
  slime.eatGulped = false;
  slime.rippleAmp = Math.max(slime.rippleAmp, 0.75);
  if (particle) slime.emitParticles(particle, particle === 'file' ? 1 : 3);
}

// The thing on the grass right now; reuses the herb slot and its stroll logic.
export function _spawnFood(slime: SlimeScene, kind: string) {
  if (!slime.foods[kind]) kind = 'herb';
  slime.pendingFood = null;
  slime.foodKind = kind;
  for (const [k, g] of Object.entries(slime.foods)) g.visible = k === kind;
  slime.herb = slime.foods[kind];
  slime.herbVisible = true;
  slime.grazingTuft = null;
  slime.herbX = Math.random() < 0.5 ? -0.96 : 0.96;
  slime.herb.position.x = slime.herbX;
  slime.herb.visible = true;
  slime.strollTarget = slime.herbX * 0.68;
  if (kind === 'crystal') slime.emitParticles('sparkles', 4);
}

// Puts a treat on the grass (e.g. a data crystal after a finished job). If the
// slime is busy or asleep it appears as soon as it is free.
export function dropFood(slime: SlimeScene, kind = 'crystal') {
  if (!slime.foods[kind]) return;
  slime.pendingFood = kind;
  slime.herbTimer = 0;
  if (slime.herbVisible && kind === 'crystal') slime._spawnFood(kind);
}

export function _eatFood(slime: SlimeScene, kind: string) {
  switch (kind) {
    case 'berry':
      slime.eat('bubbles');
      slime.emitParticles('sparkles', 4);
      slime._bounce(0.3, 1.4);
      slime.foodFx = { color: '#c58cff', amt: 0.5, t: 1.6, dur: 1.6 };
      break;
    case 'mushroom':
      slime.eat('exclaim');
      slime._bounce(0.55, 3.1);
      slime.foodFx = { color: '#ffb27a', amt: 0.35, t: 1.2, dur: 1.2 };
      break;
    case 'crystal':
      slime.eat('sparkles');
      slime.emitParticles('lightning', 3);
      slime.runePulse = 1;
      slime._camKick({ z: -0.6, shake: 0.25 });
      slime.foodFx = { color: '#8ff3ff', amt: 0.9, t: 2.2, dur: 2.2 };
      // A burst of power: it wants to try a skill right away.
      slime.forcePractice = true;
      slime.fidgetTimer = 1.4;
      break;
    default:
      slime.eat('sparkles');
  }
  slime.onFoodEaten?.(kind);
  if (kind === 'herb') slime.onHerbEaten?.();
}
