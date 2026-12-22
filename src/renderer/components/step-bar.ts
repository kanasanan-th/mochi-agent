/* "Follow the steps": the bar above the chat, the card that needs a decision, and the switch in the mode menu. Main
   keeps the state and refuses what a step does not allow; this file shows it and passes the user's clicks on. */
import { PHASES } from '../../shared/playbook-phases';
import { rightsOf, stepsApply, type StepsAction, type StepsState, type StepsView } from '../../shared/types/steps';
import { api } from '../libs/api';
import { els } from '../store/elements';
import { state } from '../store/state';
import { submitPromptText } from '../pages/chat';
import { renderPlaybookUi } from '../pages/playbook';
import { autoGrowInput } from './composer';
import { renderModeButton } from './composer-menus';
import { showNotice } from './notice';
import { setInspectorTab } from './right-inspector';
import { el, widgetButton } from './widget-dom';

const OFF: StepsView = { enabled: false, state: null, missing: [] };
let view: StepsView = OFF;
let backTo: number | null = null;
let busy = false;
/* A task waits for the start-up documents; its text stays in the message box. */
let waiting = false;
let docsError = '';
/* Projects where the user chose to start without the missing documents (until the app closes). */
const withoutDocs = new Set<string>();

const RULE = {
  read: 'อ่านอย่างเดียว ยังแก้ไฟล์ไม่ได้',
  docs: 'แก้ได้เฉพาะไฟล์เอกสาร',
  full: 'แก้ไฟล์ในโปรเจกต์ได้'
} as const;

const applies = (): boolean => view.enabled && stepsApply(state.settings.provider, state.settings.mode);
export const activeStep = (): StepsState | null => (applies() ? view.state : null);
export const stepsEnabled = (): boolean => view.enabled;

/* What the mode button adds to "Edit". */
export function stepModeLabel(): string {
  if (!applies()) return '';
  if (!view.state) return ' · ตามขั้นตอน';
  return { read: ' · ยังอ่านอย่างเดียว', docs: ' · เฉพาะเอกสาร', full: '' }[rightsOf(view.state.phase)];
}

export async function loadSteps(): Promise<void> {
  const id = state.settings.active_session_id;
  const project = state.settings.project_path;
  const next = typeof id === 'number' && project ? await api.getSteps(id, project).catch(() => OFF) : OFF;
  if (id !== state.settings.active_session_id || project !== state.settings.project_path) return;
  view = next;
  renderSteps();
}

/* For opening another chat or project: what was half decided there does not belong here. */
export function resetSteps(): void {
  backTo = null;
  waiting = false;
  docsError = '';
  view = OFF;
  renderSteps();
  void loadSteps();
}

async function change(action: StepsAction, phase = view.state?.phase ?? 1): Promise<boolean> {
  const id = state.settings.active_session_id;
  if (busy || typeof id !== 'number') return false;
  if (state.isBusy) {
    showNotice('รอ Mochi ตอบเสร็จก่อน แล้วลองอีกครั้ง');
    return false;
  }
  busy = true;
  try {
    const res = await api.changeSteps({ sessionId: id, projectPath: state.settings.project_path, action, phase });
    if ('error' in res) {
      showNotice(res.error);
      return false;
    }
    if (id === state.settings.active_session_id) view = res;
    backTo = null;
    return true;
  } catch {
    showNotice('เปลี่ยนขั้นตอนไม่สำเร็จ ลองอีกครั้ง');
    return false;
  } finally {
    busy = false;
    renderSteps();
  }
}

const go = async (action: StepsAction, message: string): Promise<void> => {
  if (await change(action)) await submitPromptText(message);
};

/* Approving the plan or the mock-up in its card. False: the card is not about the current step. */
export function approveStep(kind: string, text: string): boolean {
  if (activeStep()?.phase !== (kind === 'plan' ? 2 : 3)) return false;
  void go('next', text);
  return true;
}

export async function toggleSteps(): Promise<void> {
  if (!state.settings.project_path) {
    showNotice('เลือกโฟลเดอร์โปรเจกต์ก่อน');
    return;
  }
  const on = !view.enabled;
  if (await change(on ? 'enable' : 'disable', 1))
    showNotice(on ? 'เปิดทำตามขั้นตอนแล้ว งานถัดไปในโหมด Edit เริ่มที่ขั้น 1' : 'ปิดทำตามขั้นตอนแล้ว');
}

/* Before the first message of a task: true when the user first has to decide about missing documents. */
export function holdForDocs(text: string): boolean {
  if (!applies() || view.state || !view.missing.length || withoutDocs.has(state.settings.project_path)) return false;
  waiting = true;
  els.chatInput.value = text;
  autoGrowInput();
  renderSteps();
  return true;
}

const start = (): void => {
  waiting = false;
  docsError = '';
  withoutDocs.add(state.settings.project_path);
  const text = els.chatInput.value.trim();
  renderSteps();
  if (!text) return;
  els.chatInput.value = '';
  autoGrowInput();
  void submitPromptText(text);
};

async function createDocs(b: HTMLButtonElement): Promise<void> {
  b.disabled = true;
  b.textContent = 'กำลังสร้าง';
  try {
    const res = await api.playbookScaffoldDocs(state.settings.project_path);
    docsError = 'created' in res ? '' : res.error;
  } catch {
    docsError = 'สร้างไฟล์ไม่สำเร็จ';
  }
  await loadSteps();
  if (!view.missing.length) start();
}

const NEXT: Record<number, [label: string, message: string]> = {
  1: ['ยืนยัน ไปขั้นแผน', 'ยืนยันความต้องการ ไปขั้นแผน'],
  2: ['อนุมัติแผน', 'อนุมัติแผน ไปขั้น Mock-up'],
  3: ['ไปขั้นเอกสาร', 'Mock-up ใช้ได้ ไปขั้นเอกสาร'],
  4: ['ไปขั้น Implement', 'เอกสารเรียบร้อย ไปขั้น Implement'],
  5: ['ไปขั้นสรุป', 'ไปขั้นสรุป']
};

/* A question, plan or mock-up that still waits has its own buttons, so the bar does not repeat them. */
const cardWaits = (): boolean =>
  ['ask', 'plan', 'canvas'].some((k) => els.chatMessages.querySelector(`.mw-${k}:not(.locked)`));

function mainButtons(s: StepsState): HTMLElement[] {
  if (state.isBusy) {
    const b = widgetButton('รอ Agent ทำเสร็จ', '', () => {});
    b.disabled = true;
    return [b];
  }
  if (s.unresolved.length || s.small || backTo !== null) return [];
  const out: HTMLElement[] = [];
  const next = NEXT[s.phase];
  if (s.phase === 3) out.push(widgetButton('งานนี้ไม่มีหน้าจอ', '', () => void go('skipMockup', 'งานนี้ไม่มีหน้าจอ ไปขั้นเอกสาร')));
  if (s.replied && !cardWaits()) {
    if (next) out.push(widgetButton(next[0], 'primary', () => void go('next', next[1])));
    else
      out.push(
        widgetButton('ปิดงาน', 'primary', () => {
          void change('close').then((ok) => {
            if (ok) showNotice('ปิดงานแล้ว ข้อความถัดไปจะเริ่มงานใหม่ที่ขั้น 1');
          });
        })
      );
  }
  return out;
}

function drawBar(s: StepsState | null): void {
  const bar = els.playbookBar;
  bar.classList.toggle('steps', s !== null);
  if (!s) return renderPlaybookUi();
  bar.classList.remove('hidden');
  const list = el('div', 'st-list');
  for (const p of PHASES) {
    const past = p.id < s.phase;
    const skipped = s.skipped.includes(p.id);
    const chip = el('button', `pb-step ${past && !skipped ? 'done' : p.id === s.phase ? 'now' : ''}`.trim());
    chip.type = 'button';
    chip.textContent = `${skipped ? '–' : past ? '✓' : p.id} ${p.short}`;
    chip.title = skipped ? `ข้าม ${p.title}` : past ? `กลับไปขั้น${p.title}` : p.title;
    chip.disabled = p.id > s.phase || state.isBusy;
    if (p.id === s.phase) chip.setAttribute('aria-current', 'step');
    if (past)
      chip.addEventListener('click', () => {
        backTo = p.id;
        renderSteps();
      });
    list.append(chip);
  }
  const row = el('div', 'st-row');
  const buttons = el('div', 'mw-bar');
  buttons.append(...mainButtons(s));
  row.append(el('span', 'hp-sub', RULE[rightsOf(s.phase)]), buttons);
  bar.replaceChildren(list, row);
}

const files = (names: string[]): HTMLElement[] => [
  ...names.slice(0, 14).map((f) => el('div', 'hp-mono', f)),
  ...(names.length > 14 ? [el('div', 'hp-sub', `และอีก ${names.length - 14} ไฟล์`)] : [])
];

const card = (title: string, tone: string, body: HTMLElement[], buttons: HTMLElement[] = []): HTMLElement => {
  const w = el('div', 'mochi-widget st-card');
  w.setAttribute('role', 'group');
  w.setAttribute('aria-label', title);
  const text = el('div', 'st-body');
  text.append(...body);
  w.append(el('div', `mw-title ${tone}`.trim(), title), text);
  if (buttons.length) {
    const bar = el('div', 'mw-bar');
    bar.append(...buttons);
    w.append(bar);
  }
  return w;
};

/* At most one decision at a time. */
function currentCard(s: StepsState | null): HTMLElement | null {
  if (state.isBusy) return null;
  if (!s) {
    if (!waiting || !applies() || !view.missing.length) return null;
    const n = view.missing.length;
    const bad = el('div', 'cn-bad', `สร้างไฟล์ได้ไม่ครบ: ${docsError}`);
    bad.setAttribute('role', 'alert');
    return card(
      `ขาดเอกสารเริ่มต้น ${n} ไฟล์`,
      '',
      [
        ...(docsError ? [bad] : []),
        el('div', 'hp-sub', 'Mochi สร้างเฉพาะไฟล์ในรายการนี้ และไม่เขียนทับไฟล์เดิม งานของคุณรออยู่ในช่องพิมพ์'),
        el('div', 'hp-mono', view.missing.join(', ')) /* one paragraph, so the buttons stay in sight */
      ],
      [
        widgetButton(docsError ? 'ลองอีกครั้ง' : `สร้าง ${n} ไฟล์`, 'primary', (b) => void createDocs(b)),
        widgetButton('เริ่มโดยไม่สร้าง', '', start)
      ]
    );
  }
  if (backTo !== null) {
    const p = PHASES[backTo - 1];
    const limit = backTo === 5 ? '' : ' แต่จะแก้โค้ดต่อไม่ได้จนกว่าจะผ่านมาถึงขั้น Implement อีกครั้ง';
    return card(
      `กลับไปขั้น${p.short}ไหม`,
      '',
      [el('div', '', `ไฟล์ที่แก้แล้วยังอยู่${limit}`)],
      [
        widgetButton(`กลับไปขั้น${p.short}`, 'primary', () => void change('back', p.id)),
        widgetButton('อยู่ขั้นนี้ต่อ', '', () => {
          backTo = null;
          renderSteps();
        })
      ]
    );
  }
  if (s.unresolved.length)
    return card(
      `ย้อนไฟล์ไม่ได้ ${s.unresolved.length} ไฟล์`,
      'st-bad',
      [...files(s.unresolved), el('div', 'hp-sub', 'ขั้นนี้ไม่ควรแก้ไฟล์เหล่านี้ ตรวจก่อนแล้วค่อยไปต่อ')],
      [
        widgetButton('ดูการแก้ไข', 'primary', () => setInspectorTab('diff')),
        widgetButton('ตรวจแล้ว เก็บไฟล์ไว้', '', () => void change('accept'))
      ]
    );
  if (s.undone.length)
    return card(`! ย้อน ${s.undone.length} ไฟล์ที่ยังไม่ถึงขั้นแก้`, 'hp-warn', [
      ...files(s.undone),
      el('div', 'hp-sub', 'ขั้นนี้แก้ได้เฉพาะเอกสาร ถ้าคุณเป็นคนแก้ไฟล์นี้เอง ให้แก้อีกครั้ง')
    ]);
  if (s.small)
    return card(
      'งานนี้น่าจะเล็ก',
      '',
      [el('div', '', s.small)],
      [
        widgetButton('งานเล็ก แก้เลย', 'primary', () => void go('small', 'งานเล็ก แก้เลย')),
        widgetButton('ทำครบทุกขั้น', '', () => void go('full', 'ทำครบทุกขั้น'))
      ]
    );
  return null;
}

export function renderSteps(): void {
  const s = activeStep();
  drawBar(s);
  renderModeButton();
  els.stepCard.replaceChildren();
  const c = currentCard(s);
  if (c) els.stepCard.append(c);
}
