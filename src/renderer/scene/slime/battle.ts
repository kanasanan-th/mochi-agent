import * as THREE from 'three';
import { ROSTER, buildMonster3D, pickMonster } from '../monsters3d';
import {
  BATTLE_SLIME_SCALE,
  BOSS_X,
  HEAVY_CAST_SKILLS,
  MONSTER_X,
  SKILLS_BY_EFFORT,
  SKILL_HIT_DELAY,
  SLIME_BATTLE_X
} from './constants';
import { makeFlameMaterial, makeFxMaterial } from './materials';
import type { ImpactSpec, CastTarget, StartBattleOptions } from '../../types/scene.types';
import type { SlimeScene } from '../slime3d';

export function startBattle(
  slime: SlimeScene,
  { mode = 'ask', effort = 'medium', unlockedSkills = ['water_blade'], monster, skill }: StartBattleOptions = {}
) {
  if (!slime.battleEnabled) return;
  slime._ensureBattleStage();
  const pool = skill ? [skill] : slime._skillPool(unlockedSkills, mode, effort);
  const firstSkill = pool[Math.floor(Math.random() * pool.length)];

  const id = monster && ROSTER[monster] ? monster : pickMonster({ mode, effort });
  const isBoss = ROSTER[id].tier === 'boss';
  for (const g of Object.values(slime.monsters)) g.visible = false;
  slime.monsterId = id;
  slime._monsterModel(id).visible = true;
  slime.battle.isBoss = isBoss;

  slime.monsterX = ROSTER[id].x ?? (isBoss ? BOSS_X : MONSTER_X);
  // Stand on the forest floor wherever this monster is placed.
  slime.groundY = slime.forest ? slime._sampleGround(slime.monsterX, 0.06) : 0;
  const scale = 1;
  slime.monster.scale.setScalar(scale);
  slime.monster.position.set(slime.monsterX ?? MONSTER_X, 0, 0.06);
  slime.monster.visible = true;
  slime.battle.baseScale = scale;
  slime.battle.hits.length = 0;
  slime.battle.recoil = 0;
  slime.battle.charged = false;

  // Warp the slime straight onto its spot; arena and monster grow in.
  slime.intro = { t: 0 };
  slime.introW = { forest: 0, monster: 0 };
  slime.strollX = SLIME_BATTLE_X;
  slime.prevStrollX = SLIME_BATTLE_X;
  slime.strollTarget = SLIME_BATTLE_X;
  slime.sizeMul = BATTLE_SLIME_SCALE;
  slime.hopY = 0;
  slime.hopVel = 0;
  slime.runePulse = 1;
  slime.warpSparked = false;

  slime.battle.active = true;
  slime.battle.skill = firstSkill;
  slime.battle.pool = pool;
  slime.battle.lastSkill = null;
  slime.battle.castTimer = 0.5;
  slime.battle.hitFlash = 0;
}

// Skills the slime can cast, by tier of work.
export function _skillPool(slime: SlimeScene, unlocked: string[], mode: string, effort: string): string[] {
  const kind = effort === 'high' ? 'high' : mode === 'edit' ? 'edit' : 'default';
  const pool = SKILLS_BY_EFFORT[kind].filter((id) => unlocked.includes(id));
  return pool.length ? pool : ['water_blade'];
}

export function _pickSkill(slime: SlimeScene) {
  const pool = slime.battle.pool;
  if (!pool || pool.length <= 1) return slime.battle.skill;
  let id: string;
  do {
    id = pool[Math.floor(Math.random() * pool.length)];
  } while (id === slime.battle.lastSkill);
  return id;
}

export function _spawnSkillFx(slime: SlimeScene, skill: string) {
  slime.battle.lastSkill = skill;
  const spec = ROSTER[slime.monsterId];
  const gy = slime.groundY ?? 0;
  const targetX = slime.monster.position.x;
  const targetY = gy + Math.max(0.34, (spec?.height ?? 1.2) * 0.45);
  const hits = slime._castAt(skill, {
    from: new THREE.Vector3(slime.strollX + 0.25, (slime.groundSlimeY ?? 0) + 0.2, 0.14),
    to: new THREE.Vector3(targetX - 0.1, targetY, 0.12),
    groundY: gy
  });
  // The hit lands when the projectile arrives, not when it is cast.
  for (const d of hits) slime.battle.hits.push(d);
  slime.battle.charged = false;
  slime._castKick(skill);
}

// Slime's recoil and camera nudge when a skill leaves it.
export function _castKick(slime: SlimeScene, skill: string) {
  slime.squashVel += 3.0; // release of the wind-up
  const heavy = HEAVY_CAST_SKILLS.includes(skill);
  slime._camKick({ z: 0.35, x: -0.2, shake: heavy ? 0.5 : 0.15 });
  slime.inertiaVel.x -= 2.4;
  slime.rippleAmp = Math.max(slime.rippleAmp, 0.85);
  slime.onSkillCast?.(skill);
}

// Plays one skill from `from` to `to` (battle or practice) and returns the
// delays, in seconds, at which each hit lands.
export function _castAt(slime: SlimeScene, skill: string, { from, to, groundY }: CastTarget): number[] {
  const startX = from.x;
  const targetX = to.x + 0.1;
  const targetY = to.y;
  const gy = groundY;
  const hitAt = (delay: number, fn: () => void) => slime.vfx.schedule(delay, fn);
  const HIT_DELAY = SKILL_HIT_DELAY;
  if (skill === 'fireball') {
    slime.vfx.fireball(from, to);
    return [0.6];
  }
  if (skill === 'slime_bullet') {
    slime.vfx.slimeBullet(from, to);
    return [0.5];
  }
  if (skill === 'black_hole') {
    slime.vfx.blackHole(new THREE.Vector3(targetX - 0.15, targetY, 0.25));
    return [0.8, 1.1, 1.4, 1.75];
  }
  if (skill === 'lightning') {
    slime.vfx.lightning(to);
    return [0.12, 0.2];
  }
  if (skill === 'ice_shards') {
    slime.vfx.iceShards(from, to);
    return [0.4, 0.52, 0.64];
  }
  // The older skills keep their sprite and now land with a shared impact burst.
  const IMPACT: Record<string, ImpactSpec> = {
    water_blade: { color: 0x4fc3ff, color2: 0xe8fbff, power: 0.9, sparks: 20, drops: true },
    steel_thread: { color: 0xbfdcff, color2: 0xffffff, power: 0.8, sparks: 18 },
    megiddo: { color: 0x7fe6ff, color2: 0xffffff, power: 1.6, sparks: 30, ground: true, groundY: gy },
    black_flame: { color: 0x8a4dff, color2: 0xd9c2ff, power: 1.3, sparks: 24, smoke: true }
  };
  if (IMPACT[skill]) {
    hitAt(HIT_DELAY[skill] ?? 0.2, () => slime.vfx.impact(to, IMPACT[skill]));
  }
  if (skill === 'megiddo') {
    for (let i = 0; i < 3; i++) {
      const beam = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 1.7), makeFxMaterial(1, 0x7fe6ff, 0xffffff, i * 2.3));
      beam.position.set(targetX + (i - 1) * 0.14, 1.05, 0.08);
      slime.scene.add(beam);
      slime.skillFx.push({ mesh: beam, kind: 'megiddo', age: 0, maxAge: 0.42 });
    }
  } else if (skill === 'black_flame') {
    const orb = new THREE.Mesh(
      new THREE.PlaneGeometry(0.62, 0.9),
      makeFlameMaterial(Math.random() * 10, 0x0b0716, 0x8a4dff, { opacity: 1 })
    );
    orb.position.set(targetX, targetY + 0.22, 0.14);
    slime.scene.add(orb);
    slime.skillFx.push({ mesh: orb, kind: 'flame', age: 0, maxAge: 0.55 });
  } else if (skill === 'steel_thread') {
    const len = Math.max(0.4, targetX - startX);
    const thread = new THREE.Mesh(new THREE.PlaneGeometry(len, 0.12), makeFxMaterial(2, 0xbfdcff, 0xffffff, 0));
    thread.position.set((startX + targetX) / 2, targetY, 0.12);
    slime.scene.add(thread);
    slime.skillFx.push({ mesh: thread, kind: 'thread', age: 0, maxAge: 0.35 });
  } else {
    const blade = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 0.8), makeFxMaterial(0, 0x4fc3ff, 0xe8fbff, 0));
    blade.position.set(startX, targetY, 0.12);
    slime.scene.add(blade);
    slime.skillFx.push({ mesh: blade, kind: 'blade', startX, targetX, age: 0, maxAge: 0.34 });
  }
  return [HIT_DELAY[skill] ?? 0.2];
}

export function finishBattle(slime: SlimeScene, won = true, silent = false) {
  if (!slime.battle.active) return;
  slime.battle.active = false;
  slime.battle.hits.length = 0;
  slime.battle.recoil = 0;
  slime.monster.visible = false;
  slime.monster.rotation.z = 0;
  if (won && !silent) {
    for (let i = 0; i < 6; i++) {
      const orb = new THREE.Mesh(
        new THREE.SphereGeometry(0.055, 10, 10),
        new THREE.MeshBasicMaterial({ color: i % 2 === 0 ? 0x9fe3ff : 0xffe49e, transparent: true, opacity: 0.95 })
      );
      orb.position.set(0.88 + (Math.random() - 0.5) * 0.25, 0.3 + Math.random() * 0.25, 0.1);
      slime.scene.add(orb);
      slime.battle.orbs.push({ mesh: orb, age: 0, maxAge: 0.55 + i * 0.06, sx: orb.position.x, sy: orb.position.y });
    }
    slime._bounce(0.32, 2.2);
    slime._camKick({ z: -1.0, y: -0.1 });
  }
}

// The monster model for `id`, built the first time it is needed.
export function _monsterModel(slime: SlimeScene, id: string): THREE.Group {
  if (!slime.monsters[id]) {
    const g = buildMonster3D(id);
    g.visible = false;
    slime.monster.add(g);
    slime.monsters[id] = g;
  }
  return slime.monsters[id];
}
