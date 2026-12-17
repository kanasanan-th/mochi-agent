import * as THREE from 'three';
import { SLIME_BATTLE_X } from './constants';
import type { SlimeScene } from '../slime3d';

export function _updateMeadow(slime: SlimeScene, dt: number, t: number) {
  // Meadow sway, grass-eating tufts, Hipokute herb & idle strolling --------
  if (slime.meadow) {
    slime.meadow.visible = slime.meadowEnabled;
    if (slime.meadowEnabled) {
      if (slime.meadowBackdrop) {
        slime.meadowBackdrop.rotation.z = Math.sin(t * 1.3) * 0.015;
      }
      // Regrow any nibbled grass tufts smoothly
      for (const tuft of slime.edibleTufts || []) {
        if (tuft.userData.regrow < 1) {
          tuft.userData.regrow = Math.min(1, tuft.userData.regrow + dt * 0.12);
        }
        const s = 0.22 + tuft.userData.regrow * 0.78;
        tuft.scale.set(1, s, 1);
        tuft.position.y = 0.22 * s;
        tuft.rotation.z = Math.sin(t * 2.0 + tuft.userData.phase) * 0.06;
      }
      if (slime.state === 'idle' && !slime.sleeping && !slime.battle.active) {
        slime.herbTimer -= dt;
        if (!slime.herbVisible && !slime.practice && slime.herbTimer <= 0) {
          const r = Math.random();
          slime._spawnFood(slime.pendingFood || (r < 0.5 ? 'herb' : r < 0.78 ? 'berry' : 'mushroom'));
        }
        if (slime.herbVisible) {
          slime.herb.scale.setScalar((slime.herb.userData.base ?? 1) * (1 + Math.sin(t * 4) * 0.07));
          if (slime.foodKind === 'crystal') {
            slime.herb.position.y = 0.1 + Math.sin(t * 3) * 0.05;
            if (slime.herb.userData.spin) slime.herb.userData.spin.rotation.y = t * 2.2;
          } else {
            slime.herb.position.y = 0.02;
          }
        }
        slime.strollTimer -= dt;
        if (!slime.herbVisible && !slime.practice && slime.strollTimer <= 0) {
          // 55% chance to ooze over and munch a fresh grass tuft, 45% free stroll
          const readyTufts = (slime.edibleTufts || []).filter((tf) => tf.userData.regrow > 0.92);
          if (readyTufts.length && Math.random() < 0.55) {
            slime.grazingTuft = readyTufts[Math.floor(Math.random() * readyTufts.length)];
            slime.strollTarget = THREE.MathUtils.clamp(slime.grazingTuft.userData.x * 0.65, -0.76, 0.76);
          } else {
            slime.grazingTuft = null;
            slime.strollTarget = (Math.random() - 0.5) * 1.25;
          }
          slime.strollTimer = 3.8 + Math.random() * 4.2;
        }
        const dx = slime.strollTarget - slime.strollX;
        const wantsHop = Math.abs(dx) > 0.04 && slime.magicShowT < 0;
        slime.hopCooldown = Math.max(0, slime.hopCooldown - dt);
        slime.crawlAmt = Math.max(0, slime.crawlAmt - dt * 6);
        if (slime.hopWindup > 0) {
          slime.hopWindup -= dt;
          if (slime.hopWindup <= 0) {
            slime.hopWindup = 0;
            if (wantsHop) {
              // Release the crouch: stretch upward and launch.
              slime.hopVel = 2.1;
              slime.squashVel += 3.4;
              slime.rippleAmp = Math.max(slime.rippleAmp, 0.45);
              slime.hopCooldown = 0.36;
            }
          }
        }
        if (wantsHop) {
          // Crisp elastic slime hopping (moves along X while airborne!)
          slime.crawlDir = Math.sign(dx);
          if (slime.hopY === 0 && slime.hopVel === 0 && slime.hopCooldown <= 0 && slime.hopWindup <= 0) {
            slime.hopWindup = 0.14; // crouch first, then jump
            slime.rippleAmp = Math.max(slime.rippleAmp, 0.3);
          }
          if (slime.hopY > 0.01) {
            slime.strollX += slime.crawlDir * Math.min(Math.abs(dx), dt * 0.95);
          }
        } else {
          if (slime.magicShowT >= 0) {
            // Hovering mid-spell: no snacking.
          } else if (slime.herbVisible && Math.abs(slime.strollX - slime.herbX * 0.68) < 0.1) {
            const eaten = slime.foodKind;
            slime.herbVisible = false;
            slime.herb.visible = false;
            slime.herbTimer = 28 + Math.random() * 18;
            slime._eatFood(eaten);
          } else if (slime.grazingTuft && slime.grazingTuft.userData.regrow > 0.9) {
            slime.grazingTuft.userData.regrow = 0.05;
            slime.grazingTuft = null;
            slime.eat('grass');
          }
        }
      } else {
        slime.grazingTuft = null;
        const goalX = slime.battle.active ? SLIME_BATTLE_X : 0;
        const dx = goalX - slime.strollX;
        if (Math.abs(dx) > 0.03) {
          slime.crawlDir = Math.sign(dx);
          slime.crawlPhase += dt * 9.0;
          slime.crawlAmt += (0.85 - slime.crawlAmt) * Math.min(1, dt * 8);
        } else {
          slime.crawlAmt = Math.max(0, slime.crawlAmt - dt * 6);
        }
        slime.strollX += dx * Math.min(1, dt * 5);
      }
    } else {
      const goalX = slime.battle.active ? SLIME_BATTLE_X : 0;
      slime.crawlAmt = Math.max(0, slime.crawlAmt - dt * 6);
      slime.strollX += (goalX - slime.strollX) * Math.min(1, dt * 5);
    }
  }
}
