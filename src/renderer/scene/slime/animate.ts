import * as THREE from 'three';
import { toColor } from './palettes';
import {
  BATTLE_SLIME_SCALE,
  INTRO_FOREST,
  INTRO_MONSTER,
  INTRO_MONSTER_DELAY,
  INTRO_SLIME,
  INTRO_SLIME_DELAY,
  INTRO_TOTAL,
  LOOK_HOME,
  LOOK_TMP,
  SLEEP_AFTER
} from './constants';
import { easeOutBack, easeOutCubic } from './math';
import type { Fidget } from '../../types/scene.types';
import type { SlimeScene } from '../slime3d';

/* Values one frame of SlimeScene._animate computes in an early step and reads in a later one. */
export class AnimFrame {
  dt: number = 0;
  t: number = 0;
  high: boolean = false;
  fid: Fidget | null = null;
  fp: number = 0;
  env: number = 0;
  glow: number = 0;
  velX: number = 0;
  warpXZ: number = 0;
  magicLift: number = 0;
  shakeX: number = 0;
  shakeY: number = 0;
}

export function stepIdle(slime: SlimeScene, fm: AnimFrame): void {
  // Idle life -------------------------------------------------------------
  let eatOpen = 0;
  if (slime.eatT >= 0) {
    slime.eatT += fm.dt;
    const e = slime.eatT;
    eatOpen = e < 0.45 ? Math.min(1, e / 0.3) : Math.max(0, 1 - (e - 0.45) / 0.28);
    if (e >= 0.45 && !slime.eatGulped) {
      slime.eatGulped = true;
      slime.squashVel += 2.6;
    }
    if (e > 1.4) slime.eatT = -1;
  }
  slime.eatOpen = eatOpen;
  const idleish = slime.state === 'idle' && !slime.isSpeaking && slime.eatT < 0;
  slime.cursorStill += fm.dt;
  if (idleish) {
    slime.idleFor += fm.dt;
    if (!slime.sleeping && slime.idleFor > SLEEP_AFTER) {
      slime.sleeping = true;
      slime.fidget = null;
      slime.ambientAccum = 0;
    }
  } else {
    slime.idleFor = 0;
    slime.sleeping = false;
    slime.fidget = null;
  }

  if (idleish && !slime.sleeping) {
    if (slime.fidget) {
      slime.fidget.age += fm.dt;
      if (slime.fidget.age >= slime.fidget.dur) slime.fidget = null;
    } else if ((slime.fidgetTimer -= fm.dt) <= 0) {
      slime._startFidget();
      slime.fidgetTimer = 7 + Math.random() * 7;
    }
  }

  fm.fid = slime.fidget;
  fm.fp = fm.fid ? fm.fid.age / fm.fid.dur : 0;
  fm.env = fm.fid ? Math.sin(Math.PI * Math.min(1, fm.fp)) : 0;
  if (fm.fid) {
    if (fm.fid.type === 'hop2') {
      if (!fm.fid.flag && slime.hopY === 0) {
        fm.fid.flag = true;
        slime.hopVel = 2.3;
        slime.squashVel += 3;
      } else if (fm.fid.flag && !fm.fid.flag2 && fm.fid.age > 0.62 && slime.hopY === 0) {
        fm.fid.flag2 = true;
        slime.hopVel = 2.7;
        slime.squashVel += 3.4;
        slime.emitParticles('sparkles', 2);
      }
    } else if (fm.fid.type === 'wiggle') {
      slime.squashVel += Math.sin(fm.fid.age * 34) * 0.35;
      slime.rippleAmp = Math.max(slime.rippleAmp, 0.45 * fm.env);
      if (!fm.fid.flag) {
        fm.fid.flag = true;
        slime.emitParticles('sparkles', 2);
      }
    } else if (fm.fid.type === 'sneeze' && !fm.fid.flag && fm.fp > 0.55) {
      fm.fid.flag = true;
      slime.emitParticles('bubbles', 6);
      slime.emitParticles('exclaim', 1);
      slime._bounce(0.55, 0.9);
      slime.rippleAmp = 1;
      slime._camKick({ z: 0.2, shake: 0.2 });
    }
  }
  slime._updatePractice(fm.dt, fm.t);
  slime.yawnAmt = fm.fid?.type === 'yawn' ? fm.env : Math.max(0, slime.yawnAmt - fm.dt * 4);
}

export function stepGlow(slime: SlimeScene, fm: AnimFrame): void {
  // Colours ---------------------------------------------------------------
  const p = slime._targetPalette();
  const k = Math.min(1, fm.dt * 5);
  slime.uniforms.uTop.value.lerp(toColor(p.top), k);
  slime.uniforms.uBottom.value.lerp(toColor(p.bottom), k);
  slime.uniforms.uDeep.value.lerp(toColor(p.deep), k);
  slime.uniforms.uGlow.value.lerp(toColor(p.glow), k);

  fm.glow = p.glowAmt;
  if (slime.foodFx) {
    const fx = slime.foodFx;
    fx.t -= fm.dt;
    slime.uniforms.uGlow.value.lerp(toColor(fx.color), Math.min(1, fm.dt * 8));
    fm.glow = Math.max(fm.glow, fx.amt * Math.max(0, fx.t / fx.dur));
    if (fx.t <= 0) slime.foodFx = null;
  }
  let auraTarget = 0;
  let ringTarget = 0;
  if (slime.state === 'thinking') {
    const pulse = fm.high ? 0.22 : slime.effort === 'medium' ? 0.08 : 0.03;
    fm.glow += Math.sin(fm.t * (fm.high ? 12 : 5)) * pulse;
    auraTarget = fm.high ? 0.55 + Math.sin(fm.t * 12) * 0.15 : slime.effort === 'medium' ? 0.12 : 0;
    ringTarget = fm.high ? 0.95 : slime.effort === 'medium' ? 0.55 : 0.3;
  } else if (slime.state === 'excited') {
    auraTarget = 0.25;
    ringTarget = 0.55;
  }
  if (slime.cosmetics.magicRing && slime.state === 'idle' && !slime.sleeping) {
    ringTarget = Math.max(ringTarget, 0.34);
  }
  if (slime.cosmetics.prism && slime.state === 'idle' && !slime.sleeping) {
    fm.glow = Math.max(fm.glow, 0.14 + Math.sin(fm.t * 2.4) * 0.04);
  }
  if (slime.magicShowT >= 0) {
    ringTarget = Math.max(ringTarget, 0.85);
    auraTarget = Math.max(auraTarget, 0.32);
    fm.glow = Math.max(fm.glow, 0.26);
  }
  ringTarget = Math.max(ringTarget, slime.runePulse * 0.8);
  slime.runePulse = Math.max(0, slime.runePulse - fm.dt * 0.7);

  // Soft-body spring-damper inertia lag (upper gel trails motion & wobbles on stop)
  fm.velX = (slime.strollX - slime.prevStrollX) / Math.max(fm.dt, 0.008);
  const velY = (slime.hopY - slime.prevHopY) / Math.max(fm.dt, 0.008);
  slime.prevStrollX = slime.strollX;
  slime.prevHopY = slime.hopY;
  const targetInX = THREE.MathUtils.clamp(-fm.velX * 0.26 - slime.dragTilt.x * 1.1, -0.65, 0.65);
  const targetInY = THREE.MathUtils.clamp(-velY * 0.14, -0.55, 0.55);
  slime.inertiaVel.x += (targetInX - slime.inertia.x) * 115 * fm.dt;
  slime.inertiaVel.y += (targetInY - slime.inertia.y) * 115 * fm.dt;
  const damp = Math.exp(-7.8 * fm.dt);
  slime.inertiaVel.multiplyScalar(damp);
  slime.inertia.x += slime.inertiaVel.x * fm.dt;
  slime.inertia.y += slime.inertiaVel.y * fm.dt;
  slime.rippleAmp = Math.max(0, slime.rippleAmp - fm.dt * 1.9);

  const set = (m: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>, key: string, v: number) => {
    m.material.uniforms[key].value = v;
  };
  for (const mesh of [slime.backMesh, slime.frontMesh]) {
    mesh.material.uniforms.uTop.value.copy(slime.uniforms.uTop.value);
    mesh.material.uniforms.uBottom.value.copy(slime.uniforms.uBottom.value);
    mesh.material.uniforms.uDeep.value.copy(slime.uniforms.uDeep.value);
    mesh.material.uniforms.uGlow.value.copy(slime.uniforms.uGlow.value);
    set(mesh, 'uGlowAmt', Math.max(0, fm.glow));
    set(mesh, 'uCrawlPhase', slime.crawlPhase);
    set(mesh, 'uCrawlAmt', slime.crawlAmt);
    set(mesh, 'uCrawlDir', slime.crawlDir);
    mesh.material.uniforms.uInertia.value.copy(slime.inertia);
    set(mesh, 'uRipple', slime.rippleAmp);
    set(mesh, 'uTime', fm.t);
  }
  slime.aura.material.opacity += (auraTarget - slime.aura.material.opacity) * Math.min(1, fm.dt * 6);
  // Slow turning rays + gentle breathing keep the glow alive.
  slime.aura.material.rotation = fm.t * 0.25;
  slime.aura.scale.setScalar(3.0 * (1 + Math.sin(fm.t * 1.6) * 0.04));
  slime.ringUniforms.uAlpha.value += (ringTarget - slime.ringUniforms.uAlpha.value) * Math.min(1, fm.dt * 5);
  slime.ringUniforms.uTime.value = fm.t;
  slime.ringUniforms.uColor.value.set(fm.high && slime.state === 'thinking' ? '#ffcf6a' : '#6fd3ff');
}

export function stepSquash(slime: SlimeScene, fm: AnimFrame): void {
  // Squash & stretch: stay calm/poised when still, bouncy jello ONLY when moving or reacting
  let rest = 1.0 + Math.sin(fm.t * 1.4) * 0.008;
  if (slime.isSpeaking) rest += Math.sin(fm.t * 15) * 0.025;
  if (slime.state === 'dragging') rest = 1.12 + Math.sin(fm.t * 10) * 0.03;
  else if (slime.state === 'thinking') {
    const f = fm.high ? 14 : slime.effort === 'medium' ? 7 : 3.5;
    const a = fm.high ? 0.065 : slime.effort === 'medium' ? 0.035 : 0.018;
    rest = 1.0 + Math.sin(fm.t * f) * a;
  } else if (slime.state === 'excited') rest = 1.0 + Math.sin(fm.t * 11) * 0.07;
  else if (slime.state === 'error') rest = 0.58 + Math.sin(fm.t * 3) * 0.01;
  else if (slime.eatT >= 0) rest = slime.eatT < 0.45 ? 1.0 : 1.0 + 0.14 * Math.max(0, 1 - (slime.eatT - 0.45) / 0.9);
  else if (slime.sleeping) rest = 1.0 + Math.sin(fm.t * 1.2) * 0.03 - 0.03;
  else if (fm.fid?.type === 'stretch') rest = 1.0 + fm.env * 0.13;
  else if (fm.fid?.type === 'yawn') rest = 1.0 + fm.env * 0.06;
  else if (fm.fid?.type === 'sneeze') rest = fm.fp < 0.55 ? 1.0 + (fm.fp / 0.55) * 0.14 : 1.0 - fm.env * 0.05;
  if (slime.crawlAmt > 0.02) {
    // Distinct bouncy jello squash & stretch while inching forward
    rest = 1.0 - Math.sin(slime.crawlPhase) * 0.15 * slime.crawlAmt;
  }

  if (slime.hopY > 0.004 && slime.state !== 'dragging') {
    // Stretch along the travel direction while moving fast, rounder at the apex.
    rest += THREE.MathUtils.clamp(Math.abs(slime.hopVel), 0, 3.2) * 0.035;
  }
  if (slime.hopWindup > 0) rest = 0.8; // crouch before the jump (anticipation)
  if (slime.battle.active && slime.battle.castTimer > 0 && slime.battle.castTimer < 0.16 && !slime.battle.charged) {
    slime.battle.charged = true;
    slime.squashVel -= 2.6; // gather power just before casting
  }

  slime.squashVel += (rest - slime.squashY) * 140 * fm.dt;
  slime.squashVel *= Math.exp(-10.5 * fm.dt);
  slime.squashY += slime.squashVel * fm.dt;
  const sy = THREE.MathUtils.clamp(slime.squashY, slime.state === 'error' ? 0.42 : 0.72, 1.2);
  const sxz = 1 / Math.sqrt(sy);

  if (slime.hopY > 0 || slime.hopVel !== 0) {
    slime.hopVel -= 13.5 * fm.dt;
    slime.hopY += slime.hopVel * fm.dt;
    if (slime.hopY <= 0) {
      slime.hopY = 0;
      if (Math.abs(slime.hopVel) > 1.1) {
        slime.squashVel -= Math.abs(slime.hopVel) * 2.0;
        slime.rippleAmp = Math.max(slime.rippleAmp, Math.min(0.7, Math.abs(slime.hopVel) * 0.18));
      }
      slime.hopVel = 0;
    }
  }
  if (slime.state === 'excited' && slime.hopY === 0 && Math.sin(fm.t * 7) > 0.88) slime.hopVel = 2.2;

  // Battle: shrink toward BATTLE_SLIME_SCALE so the monsters read as large.
  slime.sizeMul += ((slime.battle.active ? BATTLE_SLIME_SCALE : 1) - slime.sizeMul) * Math.min(1, fm.dt * 4);
  // Intro: forest + monster pop in, slime materialises inside the warp column.
  fm.warpXZ = 1;
  let warpY = 1;
  if (slime.intro && slime.battle.active) {
    const it = (slime.intro.t += fm.dt);
    slime.introW.forest = easeOutBack(it / INTRO_FOREST);
    slime.introW.monster = easeOutBack((it - INTRO_MONSTER_DELAY) / INTRO_MONSTER);
    const w = easeOutCubic((it - INTRO_SLIME_DELAY) / INTRO_SLIME);
    fm.warpXZ = Math.max(0.001, w);
    warpY = THREE.MathUtils.lerp(2.6, 1, w);
    if (!slime.warpSparked && it >= INTRO_SLIME_DELAY) {
      slime.warpSparked = true;
      slime.emitParticles('sparkles', 12);
    }
    if (it >= INTRO_TOTAL) {
      slime.intro = null;
      slime.introW = { forest: 1, monster: 1 };
    }
  } else if (!slime.battle.active) {
    slime.intro = null;
  }
  slime.slimeRoot.scale.set(
    sxz * slime.sizeMul * fm.warpXZ,
    sy * slime.sizeMul * warpY,
    sxz * slime.sizeMul * fm.warpXZ
  );
  if (slime.warp) {
    const it = slime.intro?.t ?? 99;
    const u = (it - INTRO_SLIME_DELAY + 0.2) / 0.95;
    const on = slime.battle.active && u > 0 && u < 1;
    slime.warp.visible = on;
    if (on) {
      const pulse = Math.sin(Math.PI * u);
      slime.warp.material.uniforms.uOpacity.value = Math.pow(pulse, 0.7) * 1.1;
      slime.warp.material.uniforms.uTime.value = it;
      const r = 0.25 + 0.75 * (1 - u) + 0.25 * pulse;
      slime.warp.scale.set(r * (slime.sizeMul / BATTLE_SLIME_SCALE), 1, r * (slime.sizeMul / BATTLE_SLIME_SCALE));
      slime.warp.position.set(slime.strollX, (slime.groundSlimeY ?? 0) + 0.85, 0);
    }
  }

  // Special Idle Magic Practice animation (levitate -> arcane burst -> land)
  fm.magicLift = 0;
  if (slime.magicShowT >= 0) {
    const prevM = slime.magicShowT;
    slime.magicShowT += fm.dt;
    fm.magicLift = Math.sin(Math.min(1, slime.magicShowT / 2.2) * Math.PI) * 0.38;
    if (prevM < 1.0 && slime.magicShowT >= 1.0) {
      slime._camKick({ z: 0.9, shake: 0.9, roll: 0.03 }); // arcane burst: recoil back
      slime.emitParticles(slime.cosmetics.darkAura ? 'lightning' : 'stars', 6);
      slime.rippleAmp = 0.9;
      slime.squashVel -= 4.5;
    }
    if (slime.magicShowT >= 2.2) {
      slime.magicShowT = -1;
      slime.squashVel -= 4.0;
      slime.rippleAmp = 0.65;
    }
  }
  const casting = slime.magicShowT >= 0;
  const floatLift = (slime.state === 'dragging' ? 0.16 : 0) + fm.magicLift;

  slime._updateCosmetics(fm.dt, fm.t, { sxz, sy, casting, floatLift });

  if (!(slime.state === 'idle' && !slime.sleeping && !slime.battle.active && slime.meadowEnabled)) {
    slime.hopWindup = 0; // never stay crouched when the stroll logic is not running
  }

  slime._updateMeadow(fm.dt, fm.t);

  slime._updateBattle(fm.dt, fm.t);
  slime._updateSkillFx(fm.dt);
  slime._updateBattleOrbs(fm.dt);

  // Shake while thinking hard ---------------------------------------------
  fm.shakeX = 0;
  fm.shakeY = 0;
  if (slime.state === 'thinking') {
    const amp = fm.high ? 0.06 : slime.effort === 'medium' ? 0.016 : 0.004;
    const spd = fm.high ? 46 : 24;
    fm.shakeX = Math.sin(fm.t * spd) * amp;
    fm.shakeY = Math.cos(fm.t * spd * 1.3) * amp * 0.6;

    slime.ambientAccum += fm.dt;
    const every = fm.high ? 0.22 : slime.effort === 'medium' ? 0.6 : 1.4;
    if (slime.ambientAccum >= every) {
      slime.ambientAccum = 0;
      slime.emitParticles(fm.high ? 'lightning' : slime.effort === 'medium' ? 'sparkles' : 'bubbles', 1);
    }
  } else if (slime.state === 'idle') {
    slime.ambientAccum += fm.dt;
    if (slime.sleeping && slime.ambientAccum >= 1.9) {
      slime.ambientAccum = 0;
      slime.emitParticles('zzz', 1);
    } else if (!slime.sleeping && slime.ambientAccum >= 4) {
      slime.ambientAccum = 0;
      slime.emitParticles('bubbles', 1);
    }
  }
}

export function stepPlacement(slime: SlimeScene, fm: AnimFrame): void {
  const lift = (slime.state === 'dragging' ? 0.16 : 0) + fm.magicLift;
  // Scaling about the origin would lift the belly off the ground; compensate.
  const groundComp = 0.5 * (slime.slimeRoot.scale.y / slime.sizeMul) * (1 - slime.sizeMul);
  // In battle the belly rests on the forest floor; blend from the meadow height as it shrinks.
  const bw = THREE.MathUtils.clamp((1 - slime.sizeMul) / (1 - BATTLE_SLIME_SCALE), 0, 1);
  const meadowY = -0.02 + groundComp;
  const floorY = (slime.groundSlimeY ?? 0) + 0.5 * slime.slimeRoot.scale.y - 0.01;
  const baseY = slime.forest ? THREE.MathUtils.lerp(meadowY, floorY, bw) : meadowY;
  slime.slimeRoot.position.set(slime.strollX + fm.shakeX, baseY + lift + slime.hopY + fm.shakeY, 0);
  slime.aura.position.set(slime.strollX, 0.25 + (slime.hopY + fm.magicLift) * 0.5, -0.2);
  if (slime.ring) {
    // The rune circle lies on the same floor as the slime and shrinks with it.
    slime.ring.position.x = slime.strollX;
    const floor = slime.forest ? THREE.MathUtils.lerp(-0.5, (slime.groundSlimeY ?? 0) + 0.06, bw) : -0.5;
    slime.ring.position.y = floor;
    const rs = THREE.MathUtils.lerp(1, slime.sizeMul * 2.3, bw);
    slime.ring.scale.setScalar(rs);
    slime.ringUniforms.uLine.value = 1 / rs; // keep the lines a readable width when shrunk
  }

  // Dusk tone follows the battle blend; the nucleus pulses with the state's glow.
  slime.uniforms.uDusk.value = slime.forest ? bw : 0;
  if (slime.core) {
    const pulse = 0.78 + 0.22 * Math.sin(fm.t * 2.1) + Math.max(0, fm.glow) * 0.9;
    slime.core.position.set(0.04 * Math.sin(fm.t * 0.7), -0.12 + 0.05 * Math.sin(fm.t * 1.1), 0.04);
    slime.coreHalo.position.copy(slime.core.position);
    slime.core.scale.setScalar(0.9 + 0.12 * pulse);
    slime.core.material.uniforms.uOpacity.value = Math.min(1, 0.4 + pulse * 0.35);
    slime.coreHalo.material.uniforms.uOpacity.value = 0.22 + pulse * 0.2;
    for (const b of slime.bubbles) {
      const life = (fm.t * b.speed + b.off) % 1;
      const fade = Math.sin(Math.PI * life);
      b.mesh.position.set(b.bx + 0.05 * Math.sin(fm.t * 0.8 + b.off * 6), -0.3 + life * 0.85, b.bz);
      b.mesh.scale.setScalar(b.r * Math.pow(fade, 0.5) + 0.0001);
    }
  }
  if (slime.shadow) {
    const lift = THREE.MathUtils.clamp(slime.hopY, 0, 1);
    const fl = (slime.ring ? slime.ring.position.y : -0.5) - 0.003;
    const size = 2.6 * slime.sizeMul * fm.warpXZ * (1 - lift * 0.35);
    for (const m of [slime.shadow, slime.caustic]) {
      m.position.set(slime.strollX, fl, 0);
      m.scale.set(size, size * 0.62, 1);
    }
    slime.shadow.material.uniforms.uOpacity.value = 0.42 * (1 - lift * 0.7);
    slime.caustic.material.uniforms.uOpacity.value = (0.16 + Math.max(0, fm.glow) * 0.3) * (1 - lift * 0.7);
  }
}

export function stepLook(slime: SlimeScene, fm: AnimFrame): void {
  // Look + tilt: face the travel direction while hopping, or face monster in battle!
  let lookGoal = slime.lookTarget;
  let lookSpeed = 9;
  if (slime.sleeping) {
    lookGoal = LOOK_HOME;
    lookSpeed = 2;
  } else if (slime.battle.active) {
    LOOK_TMP.set(0.85, 0.05);
    lookGoal = LOOK_TMP;
    lookSpeed = 10;
  } else if (slime.hopY > 0.02 && Math.abs(slime.strollTarget - slime.strollX) > 0.04) {
    LOOK_TMP.set(slime.crawlDir * 0.85, 0.08);
    lookGoal = LOOK_TMP;
    lookSpeed = 10;
  } else if (slime.practice && slime.practice.phase !== 'walk' && slime.practice.phase !== 'cheer') {
    LOOK_TMP.set(0.9, 0.05); // watching the target
    lookGoal = LOOK_TMP;
    lookSpeed = 8;
  } else if (fm.fid?.type === 'peek') {
    LOOK_TMP.set(Math.sin(fm.fid.age * 2.2) * 0.9, 0.1 + Math.sin(fm.fid.age * 1.3) * 0.08);
    lookGoal = LOOK_TMP;
    lookSpeed = 5;
  } else if (fm.fid?.type === 'look' && fm.fp < 0.75) {
    LOOK_TMP.set(fm.fp < 0.38 ? -0.8 : 0.8, 0.12);
    lookGoal = LOOK_TMP;
    lookSpeed = 6;
  }
  slime.lookCurrent.lerp(lookGoal, Math.min(1, fm.dt * lookSpeed));
  slime.dragTilt.lerp(slime.dragTiltTarget, Math.min(1, fm.dt * 10));
  slime.dragTiltTarget.multiplyScalar(Math.exp(-6 * fm.dt));

  let idleTilt = 0;
  if (slime.sleeping) idleTilt = 0.05 + Math.sin(fm.t * 0.5) * 0.03;
  const hopTravel = Math.min(1, Math.abs(fm.velX) / 0.9);
  const hopLean =
    slime.hopY > 0.004 ? -slime.crawlDir * THREE.MathUtils.clamp(slime.hopVel, -2.5, 2.5) * 0.05 * hopTravel : 0;
  const crawlLean = slime.crawlAmt > 0.02 ? -slime.crawlDir * Math.sin(slime.crawlPhase) * 0.09 * slime.crawlAmt : 0;

  const confusedTilt = slime.state === 'confused' ? 0.14 + Math.sin(fm.t * 3.2) * 0.04 : 0;
  slime.slimeRoot.rotation.y = slime.lookCurrent.x * 0.42;
  slime.slimeRoot.rotation.x = -slime.lookCurrent.y * 0.12 + slime.dragTilt.y;
  slime.slimeRoot.rotation.z = -slime.dragTilt.x + confusedTilt + idleTilt + crawlLean + hopLean;

  slime.blinkTimer -= fm.dt;
  if (slime.blinkTimer <= 0) {
    slime.blinkAmount = 1;
    slime.blinkTimer = 2.8 + Math.random() * 3.5;
  }
  if (slime.blinkAmount > 0) slime.blinkAmount = Math.max(0, slime.blinkAmount - fm.dt * 7);

  slime._drawFace(fm.t);

  slime._updateParticles(fm.dt);
}
