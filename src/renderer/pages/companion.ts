import { soundEngine } from '../libs/sound';
import { createCompanion } from '../logic/companion-runtime';
import { DEFAULT_PREFS as COMPANION_DEFAULTS } from '../logic/companion';
import { state } from '../store/state';
import { els } from '../store/elements';
import { hideToast, toastBody, toastMore } from '../components/toast';
import { queueEvent } from './progression';
import { setChatOpen, switchTab } from './shell';
import { syncPrivacyIndicator } from './settings';
import { autoGrowInput } from '../components/composer';
import { BUILTIN_COMMANDS } from '../components/slash-menu';
import { slime } from '../store/slime';
import { updateWorkPill } from '../components/work-pill';
import { isFocusModeActive } from './productivity';
import { api } from '../libs/api';
import { esc } from '../utils/format';
import { closePopups, menuItem } from '../components/popup-menu';
import { showNotice } from '../components/notice';
import { isUiTab } from '../store/constants';
import type { CompanionLevel, Insight, InsightAction, InsightCategory, InsightMood } from '../types/companion.types';
import type { ShowInsightOptions } from '../types/ui';

/* What showInsight needs: the text, plus whatever of an Insight the caller has. */
export type InsightInput = Pick<Insight, 'text'> & Partial<Omit<Insight, 'text'>>;

// ---------------------------------------------------------------------------
// Idle companion: Mochi speaks up with a suggestion (and buttons) in the bubble
// ---------------------------------------------------------------------------
export const toastActions = document.createElement('div');
export function endInsightToast() {
  delete els.speechToast.dataset.kind;
  toastActions.classList.add('hidden');
  toastActions.innerHTML = '';
}
export function runInsightAction(a: InsightAction) {
  hideToast();
  queueEvent({ type: 'insight' });
  if (a.type === 'prompt') {
    if (state.activeTab !== 'chat') switchTab('chat');
    setChatOpen(true);
    els.chatInput.value = a.value;
    autoGrowInput();
    els.chatInput.focus(); // the message is only drafted: the user decides to send it
  } else if (a.type === 'tab') {
    if (isUiTab(a.value)) {
      switchTab(a.value);
      setChatOpen(true);
    }
  } else if (a.type === 'command') {
    BUILTIN_COMMANDS.find((c) => c.name === a.value)?.run();
  }
}
export const MOOD_REACTION: Record<InsightMood, () => void> = {
  happy: () => slime.setState('happy', { effect: 'sparkles' }),
  excited: () => slime.setState('excited', { effect: 'exclaim' }),
  confused: () => slime.setState('confused', { duration: 3.5 }),
  idle: () => {
    slime.triggerBounce(0.22, 1.2);
    slime.emitParticles('exclaim', 1);
  }
};
// quick: a short remark with no buttons (food, practice) that does not interrupt.
export function showInsight(insight: InsightInput, { quick = false }: ShowInsightOptions = {}) {
  if (state.settings.chat_open && quick) return;
  clearTimeout(state.toastTimer ?? undefined);
  state.toastTarget = null;
  toastBody.textContent = insight.text;
  toastMore.classList.add('hidden');
  toastBody.classList.remove('overflowing');
  els.speechToast.dataset.kind = 'insight';
  toastActions.innerHTML = '';
  if (!quick) {
    for (const a of insight.actions || []) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'toast-btn primary';
      b.textContent = a.label;
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        soundEngine.playClick();
        runInsightAction(a);
      });
      toastActions.appendChild(b);
    }
    const later = document.createElement('button');
    later.type = 'button';
    later.className = 'toast-btn';
    later.textContent = 'ไว้ก่อน';
    later.addEventListener('click', (e) => {
      e.stopPropagation();
      hideToast();
    });
    toastActions.appendChild(later);
    if (insight.id) {
      const never = document.createElement('button');
      never.type = 'button';
      never.className = 'toast-btn quiet';
      never.textContent = 'ไม่ต้องบอกเรื่องนี้อีก';
      never.addEventListener('click', (e) => {
        e.stopPropagation();
        if (insight.id) state.companion?.mute(insight.id);
        hideToast();
      });
      toastActions.appendChild(never);
    }
  }
  toastActions.classList.toggle('hidden', quick);
  els.speechToast.classList.remove('hidden');
  updateWorkPill();
  soundEngine.playTypePop();
  if (!quick) (MOOD_REACTION[insight.mood ?? 'idle'] || MOOD_REACTION.idle)();
  const ms = quick ? 3800 : Math.min(20000, 9000 + insight.text.length * 60);
  state.toastTimer = setTimeout(hideToast, ms);
}
export function companionState() {
  const typing = document.activeElement === els.chatInput && els.chatInput.value.trim().length > 0;
  const working = state.jobs.some((j) => j.status === 'running');
  const toastUp = !els.speechToast.classList.contains('hidden');
  return {
    busy: Boolean(
      state.settings.chat_open ||
      typing ||
      working ||
      toastUp ||
      slime.battle.active ||
      slime.state !== 'idle' ||
      slime.sleeping ||
      slime.practice ||
      isFocusModeActive()
    ),
    cursorStillSec: slime.cursorStill,
    jobs: state.jobs.map((j) => ({ id: j.id, title: j.title, status: j.status, endedAt: j.endedAt ?? undefined })),
    progression: state.progression ?? undefined
  };
}
export function startCompanion() {
  state.companion = createCompanion({
    prefs: state.settings.companion || COMPANION_DEFAULTS,
    memory: state.settings.companion_memory || undefined,
    getState: companionState,
    snapshot: () => api.companionSnapshot(),
    show: (insight) => showInsight(insight),
    save: ({ prefs, memory }) => {
      state.settings.companion = prefs;
      state.settings.companion_memory = memory;
      api.saveSettings({ companion: prefs, companion_memory: memory });
      syncPrivacyIndicator();
    }
  });
  state.companion.start();
  syncPrivacyIndicator();
}
export async function renderCompanionMenu() {
  const m = els.toolsMenu;
  const prefs = state.companion?.prefs || COMPANION_DEFAULTS;
  m.innerHTML = '';
  const add = (cls: string, html: string) => {
    const d = document.createElement('div');
    d.className = cls;
    d.innerHTML = html;
    m.appendChild(d);
    return d;
  };
  const switchRow = (label: string, on: boolean, onToggle: (v: boolean) => void, desc = '') => {
    const row = add(
      'mcp-row',
      `<span class="nm">${esc(label)}</span>${desc ? `<span class="ds">${esc(desc)}</span>` : ''}`
    );
    const sw = document.createElement('button');
    sw.type = 'button';
    sw.className = 'sw';
    sw.setAttribute('role', 'switch');
    sw.setAttribute('aria-checked', String(on));
    sw.addEventListener('click', (e) => {
      e.stopPropagation();
      onToggle(!on);
      renderCompanionMenu();
    });
    row.appendChild(sw);
  };
  add('hd', 'COMPANION · Mochi ชวนคุยตอนว่าง');
  switchRow('Mochi พูดแนะนำตอนว่าง', prefs.enabled, (v) => state.companion?.setPrefs({ enabled: v }));
  const levels: [CompanionLevel, string][] = [
    ['quiet', 'เงียบ (เฉพาะเรื่องสำคัญ)'],
    ['normal', 'ปกติ'],
    ['chatty', 'ช่างคุย']
  ];
  for (const [id, label] of levels) {
    menuItem(m, {
      label,
      selected: prefs.level === id,
      onPick: () => {
        state.companion?.setPrefs({ level: id });
        renderCompanionMenu();
      }
    });
  }
  add('hd', 'เรื่องที่ให้พูด');
  const cats: [InsightCategory, string, string][] = [
    ['work', 'งานและโปรเจกต์', 'git ที่ค้างอยู่ งานที่ล้มเหลว'],
    ['health', 'สุขภาพ', 'พักสายตา ดื่มน้ำ นอนดึก'],
    ['quest', 'ภารกิจและสตรีค', 'ใกล้เลเวลอัป ภารกิจรายวัน'],
    ['mood', 'ทักทาย', 'เช้า / กลับมาหลังพัก'],
    ['tip', 'ทริคการใช้งาน', 'ฟีเจอร์ที่อาจยังไม่รู้']
  ];
  for (const [id, label, desc] of cats) {
    switchRow(
      label,
      prefs.categories[id] !== false,
      (v) => state.companion?.setPrefs({ categories: { [id]: v } }),
      desc
    );
  }
  switchRow(
    'ดูข้อความที่ก๊อปไว้ (error / โค้ด)',
    prefs.clipboard,
    (v) => state.companion?.setPrefs({ clipboard: v }),
    'ปิดไว้เป็นค่าเริ่มต้น'
  );
  const row = (label: string, fn: () => void | Promise<void>) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'mi';
    b.innerHTML = `<span class="nm">${esc(label)}</span>`;
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      fn();
    });
    m.appendChild(b);
  };
  row('ลองให้ Mochi พูดตอนนี้เลย', async () => {
    closePopups();
    if (!(await state.companion?.preview())) showNotice('ตอนนี้ยังไม่มีอะไรจะแนะนำ');
  });
  row('เรียกคืนเรื่องที่ปิดไว้ ("ไม่ต้องบอกอีก")', () => {
    state.companion?.unmuteAll();
    showNotice('เรียกคืนเรื่องที่ปิดไว้แล้ว');
  });
  add('note', 'ข้อความที่ก๊อปจะถูกอ่านในเครื่องเท่านั้น ไม่ถูกบันทึกหรือส่งออกไปไหน ปุ่มที่แนะนำเพียงร่างข้อความไว้ให้ คุณเป็นคนกดส่งเอง');
}
export function bindCompanion(): void {
  toastActions.className = 'toast-actions hidden';
  els.speechToast.appendChild(toastActions);
}
