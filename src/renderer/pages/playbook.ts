import { PHASES, advance, goTo, phasePrompt, startPlaybook } from '../logic/playbook';
import { state } from '../store/state';
import { api } from '../libs/api';
import { els } from '../store/elements';
import { showNotice } from '../components/notice';
import { submitPromptText } from './chat';
import { closePopups, menuItem, togglePopup } from '../components/popup-menu';
import { autoGrowInput } from '../components/composer';
import { activeStep, stepsEnabled } from '../components/step-bar';
import { esc } from '../utils/format';

/* Playbooks are stored per chat, keyed by the chat id. */
export const playbookKey = (): string => String(state.settings.active_session_id);
export const activePlaybook = () => state.playbooks[playbookKey()] || null;
export function savePlaybooks() {
  api.saveSettings({ playbook: state.playbooks });
  renderPlaybookUi();
}
export function renderPlaybookUi() {
  if (activeStep()) return; /* the step bar uses the same place */
  const pb = activePlaybook();
  els.btnPlaybook.textContent = pb ? `Playbook · ${pb.phase}/6` : 'Playbook';
  els.btnPlaybook.classList.toggle('on', Boolean(pb));
  const bar = els.playbookBar;
  bar.classList.toggle('hidden', !pb);
  bar.innerHTML = '';
  if (!pb) return;
  for (const p of PHASES) {
    const chip = document.createElement('button');
    chip.type = 'button';
    const phaseState = pb.done.includes(p.id) ? 'done' : p.id === pb.phase ? 'now' : '';
    chip.className = `pb-step ${phaseState}`.trim();
    chip.title = `${p.title}: ${p.goal}`;
    chip.textContent = `${p.id}. ${p.short}`;
    chip.addEventListener('click', () => {
      state.playbooks[playbookKey()] = goTo(pb, p.id);
      savePlaybooks();
    });
    bar.appendChild(chip);
  }
}
// Sends the instructions for the current step as a message to the CLI.
export async function runPlaybookPhase(extra = '') {
  const pb = activePlaybook();
  if (!pb) return;
  if (!state.settings.project_path) {
    showNotice('เลือกโฟลเดอร์โปรเจกต์ก่อน Playbook ถึงจะอ่านและอัปเดตเอกสารได้');
    return;
  }
  if (state.isBusy) {
    showNotice('รอ Mochi ตอบเสร็จก่อน แล้วลองอีกครั้ง');
    return;
  }
  await submitPromptText(`${phasePrompt(pb.phase, { title: pb.title })}${extra ? `\n\n${extra}` : ''}`);
}
export async function renderPlaybookMenu() {
  const m = els.playbookMenu;
  const pb = activePlaybook();
  m.innerHTML = '';
  if (stepsEnabled()) {
    menuItem(m, {
      label: 'โปรเจกต์นี้ทำตามขั้นตอนอยู่แล้ว',
      desc: 'พิมพ์งานในโหมด Edit ได้เลย หรือปิด “ทำตามขั้นตอน” ในเมนูโหมดก่อนใช้ Playbook',
      disabled: true
    });
    return;
  }
  const add = (cls: string, html: string) => {
    const d = document.createElement('div');
    d.className = cls;
    d.innerHTML = html;
    m.appendChild(d);
    return d;
  };
  add('hd', 'PLAYBOOK · ถาม → แผน → mock-up → เอกสาร → implement → สรุป');
  if (!pb) {
    menuItem(m, {
      label: 'เริ่ม Playbook ใหม่',
      desc: 'ใช้ข้อความในช่องพิมพ์เป็นไอเดียของฟีเจอร์ แล้วให้ Mochi ถามจนเข้าใจ',
      onPick: async () => {
        const idea = els.chatInput.value.trim();
        state.playbooks[playbookKey()] = startPlaybook(idea.slice(0, 120));
        els.chatInput.value = '';
        autoGrowInput();
        savePlaybooks();
        closePopups();
        await runPlaybookPhase(idea ? `ไอเดียของฉัน: ${idea}` : '');
      }
    });
  } else {
    add('note', `ฟีเจอร์: ${esc(pb.title || '(ยังไม่ตั้งชื่อ)')}`);
    for (const p of PHASES) {
      menuItem(m, {
        label: `${p.id}. ${p.title}`,
        desc: p.goal,
        selected: p.id === pb.phase,
        right: pb.done.includes(p.id) ? 'เสร็จ' : '',
        onPick: () => {
          state.playbooks[playbookKey()] = goTo(pb, p.id);
          savePlaybooks();
          renderPlaybookMenu();
        }
      });
    }
    menuItem(m, {
      label: `ทำขั้นที่ ${pb.phase} (ส่งคำสั่งให้ Mochi)`,
      onPick: () => {
        closePopups();
        runPlaybookPhase();
      }
    });
    if (pb.phase < 6) {
      menuItem(m, {
        label: `เสร็จขั้นนี้ ไปขั้นที่ ${pb.phase + 1}`,
        onPick: () => {
          state.playbooks[playbookKey()] = advance(pb);
          savePlaybooks();
          closePopups();
          runPlaybookPhase();
        }
      });
    }
    menuItem(m, {
      label: 'จบ Playbook นี้',
      onPick: () => {
        delete state.playbooks[playbookKey()];
        savePlaybooks();
        closePopups();
      }
    });
  }
  // Project documents the Playbook relies on.
  if (state.settings.project_path) {
    const st = await api.playbookDocsStatus(state.settings.project_path);
    const have = (st.docs || []).filter((d) => d.exists).length;
    const total = (st.docs || []).length;
    add('hd', `เอกสารโปรเจกต์ · ${have}/${total}`);
    menuItem(m, {
      label: have === total ? 'เอกสารครบแล้ว' : 'สร้างไฟล์ที่ยังขาด',
      desc: 'AGENTS.md, WORKFLOW.md, SECURITY.md, CODE_STYLE.md, ARCHITECTURE.md ... (ไม่เขียนทับไฟล์ที่มี)',
      disabled: have === total,
      onPick: async () => {
        closePopups();
        const res = await api.playbookScaffoldDocs(state.settings.project_path);
        if (!('created' in res)) showNotice(res.error);
        else
          showNotice(
            `สร้างเอกสาร ${res.created.length} ไฟล์ (ข้ามที่มีอยู่แล้ว ${res.skipped.length}) — ขั้นที่ 4 จะให้ Mochi เติมเนื้อหา`
          );
      }
    });
  } else {
    add('note', 'เลือกโฟลเดอร์โปรเจกต์เพื่อสร้างและอ่านเอกสาร');
  }
}
export function bindPlaybook(): void {
  els.btnPlaybook.addEventListener('click', (e) => {
    e.stopPropagation();
    togglePopup(els.playbookMenu, els.btnPlaybook, renderPlaybookMenu);
  });
}
