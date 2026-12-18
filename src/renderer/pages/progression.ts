import { soundEngine } from '../libs/sound';
import { pending, state } from '../store/state';
import { els } from '../store/elements';
import { slime } from '../store/slime';
import { renderProfilePopover } from '../components/profile-card';
import { renderAchievements } from './achievements';
import { showNotice } from '../components/notice';
import { api } from '../libs/api';
import { FOOD_LINES, SKILL_NAMES } from '../store/constants';
import { showInsight } from './companion';
import { switchTab } from './shell';
import { syncNavDrawer } from '../components/nav-drawer';
import type { AchievementUnlock, ProgressionSnapshot, RpgEvent } from '../../shared/types/slime-api';
import type { ProgressEvent } from '../types/ui';

export function applyProgression(
  next: ProgressionSnapshot | null | undefined,
  rpgEvent: RpgEvent | null | undefined = null
) {
  if (!next) return;
  state.progression = next;
  if (els.lvLabel) els.lvLabel.textContent = `Lv.${next.level}`;
  syncNavDrawer();
  if (els.lvBarFill) {
    const pct = Math.min(100, Math.round((next.xp / Math.max(1, next.xpNeeded)) * 100));
    els.lvBarFill.style.width = `${pct}%`;
  }
  slime.setIdleSkills(next.unlockedSkills);
  slime.setSkin(next.activeSkin || 'aqua');
  slime.setRpgPrefs({
    meadow: next.prefs?.meadow !== false,
    battle: next.prefs?.battle !== false,
    cosmetics: next.activeCosmetics || {}
  });
  if (els.profilePop && !els.profilePop.classList.contains('hidden')) renderProfilePopover();
  if (state.activeTab === 'achievements') renderAchievements();
  if (rpgEvent?.achievements?.length) announceAchievements(rpgEvent.achievements);

  if (rpgEvent?.evolved) {
    soundEngine.playLevelUp();
    slime.emitParticles('stars', 10);
    slime.triggerBounce(0.38, 3.0);
    showNotice(`แจ้งเตือน: บรรลุเงื่อนไขแล้ว — วิวัฒนาการสู่ [${next.rank?.name}] (Lv.${next.level})!`);
  } else if (rpgEvent?.leveledUp) {
    soundEngine.playLevelUp();
    slime.emitParticles('stars', 7);
    slime.triggerBounce(0.32, 2.5);
    showNotice(`Level Up! Mochi ขึ้นสู่ Lv.${next.level} (+${rpgEvent.xpGain} Magicules)`);
  } else if (rpgEvent?.chestBonus) {
    soundEngine.playLevelUp();
    slime.emitParticles('stars', 6);
    showNotice(`Daily Quests ครบแล้ว! รับโบนัส +80 Magicules`);
  } else if (rpgEvent?.revenge) {
    showNotice(`Revenge Clear! +${rpgEvent.xpGain} Magicules`);
  }
}
export function queueEvent(e: ProgressEvent) {
  pending.events.push(e);
  if (!pending.timer) pending.timer = setTimeout(flushEvents, 5000);
}
export async function flushEvents() {
  clearTimeout(pending.timer ?? undefined);
  pending.timer = null;
  const batch = pending.events;
  pending.events = [];
  try {
    const res = await api.progressionEvents(batch);
    if (res?.progression) applyProgression(res.progression, res);
  } catch {
    /* progress is a nicety: never let it break the app */
  }
}
// Unlocks are shown one after another so several at once do not pile up.
const announceQueue: AchievementUnlock[] = [];
let announcing = false;
export function announceAchievements(list: AchievementUnlock[]) {
  announceQueue.push(...list);
  if (!announcing) nextAnnouncement();
}
export function nextAnnouncement() {
  const a = announceQueue.shift();
  if (!a) {
    announcing = false;
    return;
  }
  announcing = true;
  soundEngine.playLevelUp();
  slime.emitParticles('stars', 6);
  slime.triggerBounce(0.3, 2.2);
  showNotice(`🏆 ปลดล็อกความสำเร็จ: ${a.name} — ${a.desc} (+${a.reward} Magicules)`, () => {
    switchTab('achievements');
  });
  if (!state.settings.chat_open)
    showInsight({ text: `🏆 ${a.name}\n${a.desc} · +${a.reward} Magicules` }, { quick: true });
  setTimeout(nextAnnouncement, 3600);
}
export function bindProgression(): void {
  slime.onHerbEaten = async () => {
    soundEngine.playHerbEat();
    const res = await api.claimHerb();
    if (res?.progression) applyProgression(res.progression, res);
  };
  slime.onSkillCast = (skill) => {
    soundEngine.playSkillCast(skill);
    queueEvent({ type: 'skill', id: skill });
  };
  slime.onFoodEaten = (kind) => {
    queueEvent({ type: 'food', kind });
    if (kind !== 'herb') soundEngine.playHerbEat();
    if (FOOD_LINES[kind]) showInsight({ text: FOOD_LINES[kind] }, { quick: true });
  };
  slime.onIdleEvent = (e) => {
    if (e.type === 'practice') queueEvent({ type: 'practice' });
    if (e.type === 'practice')
      showInsight({ text: `ซ้อม ${SKILL_NAMES[e.skill ?? ''] || e.skill} อยู่ครับ` }, { quick: true });
  };
}
