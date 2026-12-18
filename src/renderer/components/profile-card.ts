import { iconSvg } from '../libs/icons';
import { soundEngine } from '../libs/sound';
import { state } from '../store/state';
import { els } from '../store/elements';
import { esc } from '../utils/format';
import { setChatOpen, switchTab } from '../pages/shell';
import { api } from '../libs/api';
import { applyProgression } from '../pages/progression';
import { closeAllDropdowns } from './dropdown';
import { closePopups } from './popup-menu';
import { slime } from '../store/slime';
import type { CosmeticFlags, SlimeSkin } from '../../shared/types/slime-api';

const COSMETIC_KEYS: (keyof CosmeticFlags)[] = ['darkAura', 'magicRing', 'halo', 'crown', 'prism'];
const isCosmeticKey = (key: string | undefined): key is keyof CosmeticFlags => COSMETIC_KEYS.some((k) => k === key);
const SKIN_LIST: { key: SlimeSkin; label: string; lv: number }[] = [
  { key: 'aqua', label: 'Aqua', lv: 1 },
  { key: 'forest', label: 'Forest', lv: 3 },
  { key: 'ember', label: 'Ember', lv: 6 },
  { key: 'sakura', label: 'Sakura', lv: 10 },
  { key: 'void', label: 'Void', lv: 15 }
];
const isSkinKey = (key: string | undefined): key is SlimeSkin => SKIN_LIST.some((s) => s.key === key);

// ---------------------------------------------------------------------------
// Slime RPG Progression, Profile Popover & 3D Meadow/Battle sync
// ---------------------------------------------------------------------------
export function renderProfilePopover() {
  if (!state.progression || !els.profilePop) return;
  const p = state.progression;
  const pct = Math.min(100, Math.round((p.xp / Math.max(1, p.xpNeeded)) * 100));
  const maxStat = Math.max(1, p.stats?.int || 1, p.stats?.dex || 1, p.stats?.wis || 1);
  const statPct = (v: number | undefined) => Math.max(18, Math.round(((v || 1) / maxStat) * 100));

  const questsHtml = (p.daily?.quests || [])
    .map(
      (q) =>
        `<div class="prof-quest${q.claimed ? ' done' : ''}">` +
        `<span class="prof-q-left">${q.claimed ? iconSvg('check', 14) : ''}<span class="prof-q-title">${esc(q.title)}</span></span>` +
        `<span class="prof-q-right">${q.progress}/${q.target} · +${q.reward}</span></div>`
    )
    .join('');

  const cosList: { key: keyof CosmeticFlags; label: string; lv: number }[] = [
    { key: 'darkAura', label: 'Dark Aura', lv: 2 },
    { key: 'magicRing', label: 'Magic Orbs', lv: 3 },
    { key: 'halo', label: 'Radiant Halo', lv: 5 },
    { key: 'crown', label: 'Crown', lv: 10 },
    { key: 'prism', label: 'Prism', lv: 15 }
  ];
  const cosHtml = cosList
    .map((c) => {
      const unlocked = Boolean(p.unlockedCosmetics?.[c.key]);
      const on = Boolean(p.activeCosmetics?.[c.key]);
      const right = unlocked
        ? `<span class="prof-dot"></span>`
        : `<span class="prof-lock">${iconSvg('lock', 12)}Lv.${c.lv}</span>`;
      return `<button type="button" class="prof-toggle${on ? ' on' : ''}" data-cos="${c.key}" ${unlocked ? '' : 'disabled'}><span>${esc(c.label)}</span>${right}</button>`;
    })
    .join('');

  const skinHtml = SKIN_LIST.map((s) => {
    const unlocked = s.key === 'aqua' || Boolean(p.unlockedSkins?.[s.key]);
    const on = (p.activeSkin || 'aqua') === s.key;
    const right = unlocked
      ? `<span class="prof-dot"></span>`
      : `<span class="prof-lock">${iconSvg('lock', 12)}Lv.${s.lv}</span>`;
    return `<button type="button" class="prof-toggle${on ? ' on' : ''}" data-skin="${s.key}" ${unlocked ? '' : 'disabled'}><span>${esc(s.label)}</span>${right}</button>`;
  }).join('');

  els.profilePop.innerHTML =
    `<div class="prof-head">` +
    `<div class="prof-title-wrap"><span class="prof-lv-badge">Lv.${p.level}</span>` +
    `<div><div class="prof-rank">${esc(p.rank?.name || 'Slime')}</div>` +
    `<div class="prof-sub">${esc(p.rank?.titleTh || '')}</div></div></div>` +
    `<span class="prof-streak">${p.streak || 0}d · ×${p.streakMultiplier || 1}</span></div>` +
    `<div class="prof-xp-wrap"><div class="prof-xp-meta"><span>${p.xp} / ${p.xpNeeded} Magicules</span><span>${pct}%</span></div>` +
    `<div class="prof-xp-track"><div class="prof-xp-fill" style="width:${pct}%"></div></div></div>` +
    `<div class="prof-stats">` +
    `<div class="prof-stat"><div class="prof-stat-top"><span>INT</span><b>${p.stats?.int || 1}</b></div><div class="prof-stat-bar"><i style="width:${statPct(p.stats?.int)}%"></i></div></div>` +
    `<div class="prof-stat"><div class="prof-stat-top"><span>DEX</span><b>${p.stats?.dex || 1}</b></div><div class="prof-stat-bar"><i style="width:${statPct(p.stats?.dex)}%"></i></div></div>` +
    `<div class="prof-stat"><div class="prof-stat-top"><span>WIS</span><b>${p.stats?.wis || 1}</b></div><div class="prof-stat-bar"><i style="width:${statPct(p.stats?.wis)}%"></i></div></div></div>` +
    `<div class="prof-section"><div class="prof-sec-head"><span class="prof-sec-title">Daily Quests</span>` +
    `${p.daily?.chestClaimed ? '<span class="prof-sec-note">Chest Claimed</span>' : ''}</div>` +
    `<div class="prof-quests">${questsHtml}</div></div>` +
    `<button type="button" class="prof-ach" data-open-ach="1"><span>${iconSvg('check', 14)} Achievements</span><b>${p.achievementsUnlocked || 0} / ${p.achievementsTotal || 0}</b></button>` +
    `<div class="prof-section"><div class="prof-sec-title">World</div><div class="prof-grid-2">` +
    `<button type="button" class="prof-toggle${p.prefs?.meadow ? ' on' : ''}" data-pref="meadow"><span>Grass Meadow</span><span class="prof-dot"></span></button>` +
    `<button type="button" class="prof-toggle${p.prefs?.battle ? ' on' : ''}" data-pref="battle"><span>RPG Battle</span><span class="prof-dot"></span></button></div></div>` +
    `<div class="prof-section"><div class="prof-sec-title">Quick Care</div><div class="prof-grid-3">` +
    `<button type="button" class="prof-toggle" data-care="pet"><span>Pet</span></button>` +
    `<button type="button" class="prof-toggle" data-care="berry"><span>Berry</span></button>` +
    `<button type="button" class="prof-toggle" data-care="crystal"><span>Crystal</span></button></div></div>` +
    `<div class="prof-section"><div class="prof-sec-title">Elemental Skin</div><div class="prof-grid-2">${skinHtml}</div></div>` +
    `<div class="prof-section"><div class="prof-sec-title">Cosmetics</div><div class="prof-grid-2">${cosHtml}</div></div>`;

  els.profilePop.querySelector('[data-open-ach]')?.addEventListener('click', (e) => {
    e.stopPropagation();
    els.profilePop.classList.add('hidden');
    setChatOpen(true);
    switchTab('achievements');
  });
  els.profilePop.querySelectorAll<HTMLElement>('[data-pref]').forEach((btn) => {
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const key = btn.dataset.pref;
      if ((key !== 'meadow' && key !== 'battle') || !state.progression) return;
      const next = await api.updateProgressionPrefs({ [key]: !state.progression.prefs[key] });
      soundEngine.playTypePop();
      applyProgression(next);
    });
  });
  els.profilePop.querySelectorAll<HTMLElement>('[data-cos]').forEach((btn) => {
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const key = btn.dataset.cos;
      if (!isCosmeticKey(key) || !state.progression) return;
      const next = await api.updateProgressionPrefs({ cosmetics: { [key]: !state.progression.prefs.cosmetics[key] } });
      soundEngine.playTypePop();
      applyProgression(next);
    });
  });
  els.profilePop.querySelectorAll<HTMLElement>('[data-skin]').forEach((btn) => {
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const key = btn.dataset.skin;
      if (!isSkinKey(key) || !state.progression) return;
      const next = await api.updateProgressionPrefs({ skin: key });
      soundEngine.playTypePop();
      applyProgression(next);
    });
  });
  els.profilePop.querySelectorAll<HTMLElement>('[data-care]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const kind = btn.dataset.care;
      if (kind === 'pet') {
        soundEngine.playClick();
        slime.setState('happy', { effect: 'sparkles', duration: 2.2 });
        slime.triggerBounce(0.32, 2.2);
        slime.emitParticles('sparkles', 5);
      } else if (kind === 'berry' || kind === 'crystal') {
        soundEngine.playTypePop();
        slime.dropFood(kind);
      }
    });
  });
}
export function bindCard(): void {
  els.btnLevel?.addEventListener('click', (e) => {
    e.stopPropagation();
    closeAllDropdowns();
    closePopups();
    const willOpen = els.profilePop.classList.contains('hidden');
    els.profilePop.classList.toggle('hidden', !willOpen);
    if (willOpen) {
      renderProfilePopover();
      soundEngine.playTypePop();
    }
  });
  document.addEventListener('click', (e) => {
    if (
      els.profilePop &&
      !els.profilePop.classList.contains('hidden') &&
      !(e.target instanceof Node && els.profilePop.contains(e.target)) &&
      e.target !== els.btnLevel
    ) {
      els.profilePop.classList.add('hidden');
    }
  });
}
