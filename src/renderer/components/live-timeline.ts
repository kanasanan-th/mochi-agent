import { iconSvg } from '../libs/icons';
import { formatModelName } from '../logic/model-format';
import {
  appendLiveStep,
  formatElapsed,
  isHeartbeatLog,
  logEntryToLiveStep,
  type LiveStep
} from '../logic/live-timeline';
import type { AgentLogEntry, ChatMode } from '../../shared/types/slime-api';

export interface LiveTimelineOptions {
  container: HTMLElement;
  providerName: string;
  model: string;
  mode: ChatMode;
  onStop: () => void;
  onOpenJobs: () => void;
}

export interface LiveTimelineHandle {
  readonly element: HTMLElement;
  pushLog(entry: AgentLogEntry): void;
  setStopping(): void;
  destroy(): void;
}

const STEP_GLYPH: Record<LiveStep['status'], string> = {
  ok: '✓',
  run: '◉',
  warn: '!',
  fail: '✕'
};

/* Style A — Inline Live Timeline Bubble rendered directly in #chatMessages while an agent runs.
   All streamed log/tool text is written with textContent only (never innerHTML). */
export function mountLiveTimeline(opts: LiveTimelineOptions): LiveTimelineHandle {
  const startedAt = Date.now();
  let steps: LiveStep[] = [];
  let hiddenTotal = 0;
  let destroyed = false;

  const bubble = document.createElement('div');
  bubble.className = 'bubble assistant live-bubble';
  bubble.setAttribute('aria-live', 'polite');

  const head = document.createElement('div');
  head.className = 'live-head';

  const titleWrap = document.createElement('span');
  titleWrap.className = 'live-title';
  const dot = document.createElement('span');
  dot.className = 'live-dot';
  const statusText = document.createElement('span');
  statusText.className = 'live-status-text';
  statusText.textContent = 'กำลังเริ่มทำงาน…';
  titleWrap.append(dot, statusText);

  const timerEl = document.createElement('span');
  timerEl.className = 'live-timer';
  timerEl.textContent = '0:00';
  head.append(titleWrap, timerEl);

  const bar = document.createElement('div');
  bar.className = 'bar';
  const barFill = document.createElement('div');
  barFill.className = 'bar-fill';
  bar.appendChild(barFill);

  const listEl = document.createElement('div');
  listEl.className = 'live-steps';
  const emptyHint = document.createElement('div');
  emptyHint.className = 'live-step-empty';
  emptyHint.textContent = 'กำลังเชื่อมต่อกับ CLI…';
  listEl.appendChild(emptyHint);

  const foot = document.createElement('div');
  foot.className = 'live-foot';

  const metaEl = document.createElement('span');
  metaEl.className = 'live-meta';
  const modelText = opts.model && opts.model !== 'default' ? ` · ${formatModelName(opts.model)}` : '';
  metaEl.textContent = `${opts.providerName}${modelText} · ${opts.mode === 'ask' ? 'Ask' : 'Edit'}`;

  const actions = document.createElement('span');
  actions.className = 'live-actions';

  const jobsBtn = document.createElement('button');
  jobsBtn.type = 'button';
  jobsBtn.className = 'live-btn';
  jobsBtn.title = 'เปิดแท็บ Jobs และ log เต็ม';
  jobsBtn.textContent = 'Jobs';
  jobsBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    opts.onOpenJobs();
  });

  const stopBtn = document.createElement('button');
  stopBtn.type = 'button';
  stopBtn.className = 'live-btn danger';
  stopBtn.title = 'หยุดงานนี้';
  stopBtn.innerHTML = `${iconSvg('stop', 12)}<span>Stop</span>`;
  stopBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    stopBtn.disabled = true;
    statusText.textContent = 'กำลังหยุดงาน…';
    opts.onStop();
  });

  actions.append(jobsBtn, stopBtn);
  foot.append(metaEl, actions);

  bubble.append(head, bar, listEl, foot);
  opts.container.querySelector('.empty-state')?.remove();
  opts.container.appendChild(bubble);
  opts.container.scrollTop = opts.container.scrollHeight;

  const renderSteps = () => {
    listEl.innerHTML = '';
    if (hiddenTotal > 0) {
      const more = document.createElement('div');
      more.className = 'live-step-more';
      more.textContent = `…ก่อนหน้านี้ ${hiddenTotal} ขั้น`;
      listEl.appendChild(more);
    }
    for (const s of steps) {
      const row = document.createElement('div');
      row.className = `live-step ${s.status}`;
      const glyph = document.createElement('span');
      glyph.className = 'live-step-glyph';
      glyph.textContent = STEP_GLYPH[s.status];
      const badge = document.createElement('span');
      badge.className = `live-step-badge k-${s.kind}`;
      badge.textContent = s.badge;
      const text = document.createElement('span');
      text.className = 'live-step-text';
      text.textContent = s.text;
      text.title = s.text;
      row.append(glyph, badge, text);
      listEl.appendChild(row);
    }
    opts.container.scrollTop = opts.container.scrollHeight;
  };

  const ticker = setInterval(() => {
    if (destroyed) return;
    timerEl.textContent = formatElapsed(Date.now() - startedAt);
  }, 1000);

  return {
    element: bubble,
    pushLog(entry: AgentLogEntry) {
      if (destroyed) return;
      if (isHeartbeatLog(entry)) {
        statusText.textContent = 'กำลังรอคำตอบจากโมเดล…';
        return;
      }
      const step = logEntryToLiveStep(entry);
      if (!step) return;
      const res = appendLiveStep(steps, step);
      steps = res.steps;
      hiddenTotal += res.hiddenCount;
      statusText.textContent =
        step.kind === 'skill'
          ? 'กำลังเรียกใช้ Skill…'
          : step.kind === 'mcp'
            ? 'กำลังเรียกใช้ MCP…'
            : step.kind === 'cmd'
              ? 'กำลังรันคำสั่ง…'
              : step.kind === 'file'
                ? 'กำลังอ่าน/แก้ไขไฟล์…'
                : step.kind === 'tool'
                  ? 'กำลังใช้เครื่องมือ…'
                  : step.status === 'fail'
                    ? 'พบข้อผิดพลาด'
                    : 'กำลังดำเนินการ…';
      renderSteps();
    },
    setStopping() {
      if (destroyed) return;
      stopBtn.disabled = true;
      statusText.textContent = 'กำลังหยุดงาน…';
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      clearInterval(ticker);
      bubble.remove();
    }
  };
}
