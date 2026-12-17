import { MONSTER_X } from './constants';
import { setFxOpacity } from './materials';
import type { SlimeScene } from '../slime3d';

export function _updateBattle(slime: SlimeScene, dt: number, t: number) {
  if (slime.forest) {
    slime.forest.visible = slime.battle.active && slime.monster.visible;
    slime.forest.scale.setScalar(Math.max(0.001, slime.introW.forest));
  }
  // 3D RPG Battle animation (Swee minion / animated Dragon boss + hit recoil)
  if (slime.battle.active && slime.monster.visible) {
    // The .glb models arrive asynchronously, so their joints are read each frame.
    const bounce = slime.battle.recoil;
    // They stay put, facing the slime; a skill hit makes them flinch back and shake.
    const gY = slime.groundY ?? 0;
    const active = slime.monsters[slime.monsterId];
    slime.monster.position.y = gY;
    slime.monster.rotation.z = -bounce * 0.22; // lean away from the slime (+x)
    const u = active?.userData || {};
    if (u.mixer) {
      u.mixer.timeScale = 0.4 + bounce * 1.6; // calm breathing, thrashes when hurt
      u.mixer.update(dt);
    } else if (u.body) {
      const breathe = Math.sin(t * 2.2) * 0.02;
      u.body.scale.set(1 + breathe + bounce * 0.1, 1 - breathe - bounce * 0.16, 1 + breathe + bounce * 0.1);
      u.body.rotation.z = Math.sin(t * 40) * 0.08 * bounce;
    }
    for (let i = slime.battle.hits.length - 1; i >= 0; i--) {
      slime.battle.hits[i] -= dt;
      if (slime.battle.hits[i] <= 0) {
        slime.battle.hits.splice(i, 1);
        slime.battle.hitFlash = 0.25;
        slime.battle.recoil = 1;
        slime._camKick({ z: -0.55, x: 0.35, shake: 0.7 });
      }
    }
    slime.battle.castTimer -= dt;
    if (slime.battle.castTimer <= 0) {
      const sk = slime._pickSkill();
      slime._spawnSkillFx(sk);
      const slow = sk === 'black_hole' ? 1.6 : sk === 'ice_shards' || sk === 'lightning' ? 0.5 : 0;
      slime.battle.castTimer = (slime.effort === 'high' ? 1.15 : 1.75) + slow;
    }
    const mats = active?.userData?.materials || [];
    // Knock-back + squash on impact, then it settles back.
    const rc = slime.battle.recoil;
    slime.battle.recoil = Math.max(0, rc - dt * 3.2);
    const bs = slime.battle.baseScale;
    const mi = Math.max(0.001, slime.introW.monster);
    slime.monster.scale.set(bs * mi * (1 + rc * 0.05), bs * mi * (1 - rc * 0.08), bs * mi * (1 + rc * 0.05));
    if (slime.battle.hitFlash > 0) {
      slime.battle.hitFlash = Math.max(0, slime.battle.hitFlash - dt);
      slime.monster.position.x =
        (slime.monsterX ?? MONSTER_X) + rc * 0.1 + Math.sin(slime.battle.hitFlash * 55) * 0.05 * rc;
      const flashOn = slime.battle.hitFlash > 0.12;
      for (const m of mats) m.emissive?.setHex(flashOn ? 0x662222 : 0x000000);
    } else {
      slime.monster.position.x = (slime.monsterX ?? MONSTER_X) + rc * 0.1;
      for (const m of mats) m.emissive?.setHex(0x000000);
    }
  }
}

export function _updateSkillFx(slime: SlimeScene, dt: number) {
  for (let i = slime.skillFx.length - 1; i >= 0; i--) {
    const fx = slime.skillFx[i];
    fx.age += dt;
    // Skills burst out of the gel, so they must draw over the slime body.
    fx.mesh.renderOrder = 5;
    const p = fx.age / fx.maxAge;
    if (p >= 1) {
      slime.scene.remove(fx.mesh);
      fx.mesh.geometry.dispose();
      fx.mesh.material.dispose();
      slime.skillFx.splice(i, 1);
      continue;
    }
    if (fx.kind === 'blade') {
      const e = Math.pow(p, 1.5); // accelerates toward the target
      const { startX = 0, targetX = 0 } = fx;
      fx.mesh.position.x = startX + (targetX - startX) * e;
      // Crescent stays edge-on to the flight path and stretches with speed.
      fx.mesh.scale.set(0.8 + e * 0.5, 1, 1);
      setFxOpacity(fx.mesh, 1 - p * 0.4);
    } else if (fx.kind === 'megiddo') {
      const w = 1 + Math.sin(p * Math.PI) * 0.7;
      fx.mesh.scale.set(w, 1, 1);
      setFxOpacity(fx.mesh, (1 - p) * (p < 0.1 ? p * 10 : 1));
    } else if (fx.kind === 'flame') {
      fx.mesh.scale.setScalar(1 + p * 0.9);
      setFxOpacity(fx.mesh, 1 - p * p);
    } else {
      setFxOpacity(fx.mesh, 1 - p);
    }
    if (fx.mesh.material.uniforms) fx.mesh.material.uniforms.uTime.value = fx.age;
  }
}

export function _updateBattleOrbs(slime: SlimeScene, dt: number) {
  for (let i = slime.battle.orbs.length - 1; i >= 0; i--) {
    const o = slime.battle.orbs[i];
    o.age += dt;
    const p = Math.min(1, o.age / o.maxAge);
    if (p >= 1) {
      slime.scene.remove(o.mesh);
      o.mesh.geometry.dispose();
      o.mesh.material.dispose();
      slime.battle.orbs.splice(i, 1);
      continue;
    }
    const ease = p * p;
    o.mesh.position.x = o.sx + (slime.strollX - o.sx) * ease;
    o.mesh.position.y = o.sy + (0.28 - o.sy) * ease + Math.sin(p * Math.PI) * 0.25;
    o.mesh.scale.setScalar(1 - p * 0.6);
  }
}
