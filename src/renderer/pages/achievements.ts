import { state } from '../store/state';
import { els } from '../store/elements';
import { MONSTER_INFO, SKILL_LEVELS, SKILL_NAMES } from '../store/constants';
import { esc } from '../utils/format';
import type { AchievementView } from '../../shared/types/slime-api';

export function renderAchievements() {
  const p = state.progression;
  const root = els.achRoot;
  if (!p || !root) return;
  const list = p.achievementList || [];
  const total = p.achievementsTotal || list.length;
  const got = p.achievementsUnlocked || 0;
  const pct = total ? Math.round((got / total) * 100) : 0;
  const monsters = p.bestiary?.monsters || {};
  const skills = p.bestiary?.skills || {};

  const bestiary = MONSTER_INFO.map((m) => {
    const n = monsters[m.id] || 0;
    return (
      `<div class="ach-mon${n ? ' seen' : ''}${m.boss ? ' boss' : ''}" title="${esc(m.name)}">` +
      `<div class="ach-mon-face">${n ? esc(m.name[0]) : '?'}</div>` +
      `<div class="ach-mon-name">${n ? esc(m.name) : '???'}</div>` +
      `<div class="ach-mon-n">${n ? `×${n}` : m.boss ? 'บอส' : ''}</div></div>`
    );
  }).join('');

  const skillChips = Object.entries(SKILL_LEVELS)
    .map(([id, lv]) => {
      const n = skills[id] || 0;
      const unlocked = (p.unlockedSkills || []).includes(id);
      return `<span class="ach-skill${unlocked ? '' : ' locked'}" title="${unlocked ? '' : `ปลดล็อกที่ Lv.${lv}`}">${esc(SKILL_NAMES[id] || id)}${unlocked ? ` · ${n}` : ` · Lv.${lv}`}</span>`;
    })
    .join('');

  const row = (a: AchievementView) => {
    const done = Boolean(a.unlockedAt);
    const w = Math.round((Math.min(a.value, a.target) / Math.max(1, a.target)) * 100);
    const when = done ? new Date(a.unlockedAt).toLocaleDateString('th-TH', { day: 'numeric', month: 'short' }) : '';
    return (
      `<div class="ach-row${done ? ' done' : ''}">` +
      `<div class="ach-badge">${done ? '🏆' : a.secret ? '？' : '🔒'}</div>` +
      `<div class="ach-body"><div class="ach-name">${esc(a.name)}</div><div class="ach-desc">${esc(a.desc)}</div>` +
      `<div class="ach-bar"><i style="width:${w}%"></i></div></div>` +
      `<div class="ach-side">${done ? `<span class="ach-when">${esc(when)}</span>` : `<span>${a.secret ? '' : `${a.value}/${a.target}`}</span>`}<b>+${a.reward}</b></div></div>`
    );
  };

  const sections = (p.achievementCategories || [])
    .map((c) => {
      const items = list.filter((a) => a.category === c.id);
      if (!items.length) return '';
      const done = items.filter((a) => a.unlockedAt).length;
      const ordered = [...items.filter((a) => !a.unlockedAt), ...items.filter((a) => a.unlockedAt)];
      return `<div class="ach-sec"><div class="ach-sec-head"><span>${esc(c.name)}</span><span>${done}/${items.length}</span></div>${ordered.map(row).join('')}</div>`;
    })
    .join('');

  root.innerHTML =
    `<div class="ach-summary"><div class="ach-sum-top"><b>${got} / ${total}</b><span>ความสำเร็จที่ปลดล็อก</span><span class="ach-pct">${pct}%</span></div>` +
    `<div class="ach-bar big"><i style="width:${pct}%"></i></div></div>` +
    `<div class="ach-sec"><div class="ach-sec-head"><span>ตำรามอนสเตอร์</span><span>${MONSTER_INFO.filter((m) => monsters[m.id]).length}/${MONSTER_INFO.length}</span></div><div class="ach-bestiary">${bestiary}</div></div>` +
    `<div class="ach-sec"><div class="ach-sec-head"><span>สกิลที่ใช้</span></div><div class="ach-skills">${skillChips}</div></div>` +
    sections;
}
