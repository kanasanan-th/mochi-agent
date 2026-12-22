import { iconSvg } from '../libs/icons';
import { soundEngine } from '../libs/sound';
import { state } from '../store/state';
import { syncMinis, updateWorkPill } from '../components/work-pill';
import { els } from '../store/elements';
import { esc, fmtTime, folderName } from '../utils/format';
import { api } from '../libs/api';
import { openSession, renderSessions } from './sessions';
import { pushLiveTimelineLog } from './chat';
import { formatElapsed } from '../logic/live-timeline';
import { formatToolMs, reportsTools, summarizeToolKinds, toolStatusMark } from '../logic/job-tools';
import { LOG_TAGS } from '../store/constants';
import { switchTab } from './shell';
import { refreshInspector } from '../components/right-inspector';
import { slime } from '../store/slime';
import { query } from '../utils/dom';
import type { AgentLogEntry, Job } from '../../shared/types/slime-api';
import type { ActivityItem } from '../../shared/types/activity';

// ---------------------------------------------------------------------------
// Jobs + activity log
// ---------------------------------------------------------------------------
/* Every tool call of a job: what it is, what it was asked, whether it worked, how long it took, and what it returned
   (open a call to read the output). Text goes in with textContent only. */
function toolCallList(tools: ActivityItem[]): HTMLElement {
  const list = document.createElement('div');
  list.className = 'tc-list';
  for (const t of tools) {
    const head = document.createElement('div');
    head.className = `tc-row ${t.status}`;
    const kind = document.createElement('span');
    kind.className = `tc-kind k-${t.kind}`;
    kind.textContent = t.kind;
    const name = document.createElement('span');
    name.className = 'tc-name';
    name.textContent = t.name;
    const detail = document.createElement('span');
    detail.className = 'tc-detail';
    detail.textContent = t.detail;
    const meta = document.createElement('span');
    meta.className = 'tc-meta';
    meta.textContent = `${toolStatusMark(t.status)} ${formatToolMs(t.ms)}`.trim();
    head.append(kind, name, detail, meta);
    if (t.output) {
      const box = document.createElement('details');
      box.className = 'tc-item';
      const sum = document.createElement('summary');
      sum.appendChild(head);
      const out = document.createElement('pre');
      out.className = 'tc-out';
      out.textContent = t.output;
      box.append(sum, out);
      list.appendChild(box);
    } else {
      list.appendChild(head);
    }
  }
  return list;
}

/* Shown when a job has no tool calls: a CLI that prints plain text cannot tell Mochi what it called. */
function noToolsNote(j: Job): HTMLElement | null {
  if (reportsTools(j.provider)) return null;
  const note = document.createElement('div');
  note.className = 'tc-note';
  note.textContent = `${j.provider} ไม่ส่งข้อมูลการเรียก tool ให้ Mochi จึงแสดงรายการ skill/MCP ไม่ได้`;
  return note;
}

export function renderJobs() {
  const running = state.jobs.filter((j) => j.status === 'running');
  syncMinis();
  updateWorkPill();
  els.jobsSummary.textContent = `${running.length} running · ${state.jobs.length} total`;
  refreshInspector();

  if (running.length > 0) {
    const elapsed = formatElapsed(Date.now() - running[0].startedAt);
    els.jobsChip.textContent = running.length === 1 ? `1 job · ${elapsed}` : `${running.length} jobs · ${elapsed}`;
    els.jobsChip.classList.toggle('hidden', state.activeTab === 'jobs');
  } else {
    els.jobsChip.classList.add('hidden');
  }
  /* Inline Live Timeline Bubble in chat replaces the old live-ticker bar. */
  els.liveTicker.classList.add('hidden');

  els.jobsList.innerHTML = '';
  if (state.jobs.length === 0) {
    els.jobsList.innerHTML =
      '<div class="muted" style="padding:6px 4px">No jobs yet. They appear here while an agent is working.</div>';
    return;
  }

  const mmss = (ms: number) => {
    const t = Math.max(0, Math.round(ms / 1000));
    return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
  };
  const modeTag = (j: Job) =>
    j.mode
      ? `<span class="mode-tag ${j.mode === 'ask' ? 'ask' : 'edit'}">${j.mode === 'ask' ? 'Ask' : 'Edit'}</span>`
      : '';

  const finished = state.jobs.filter((j) => j.status !== 'running');

  for (const j of running) {
    const where = j.projectPath ? `${folderName(j.projectPath)}${j.scope ? ' / ' + j.scope : ''}` : 'no project';
    const card = document.createElement('div');
    card.className = 'job-card running';
    card.innerHTML = `
      <div class="job-top">
        <div class="job-info">
          <div class="job-title">${esc(j.title)}</div>
          <div class="job-sub">${esc(j.provider)} · ${esc(j.model)} · ${esc(j.effort)} ${modeTag(j)} · ${esc(where)}</div>
        </div>
      </div>
      <div class="bar"><div class="bar-fill"></div></div>
      <div class="job-step"><span class="mono">${esc(j.lastLog || '')}</span><span>${mmss(Date.now() - j.startedAt)}</span></div>
    `;
    const stop = document.createElement('button');
    stop.type = 'button';
    stop.className = 'btn mini danger';
    stop.title = 'Stop this job';
    stop.innerHTML = `${iconSvg('stop', 12)}Stop`;
    stop.addEventListener('click', () => api.cancelJob(j.id));
    query(card, '.job-top', HTMLElement).appendChild(stop);
    const skills = j.skills || [];
    const mcps = j.mcps || [];
    if (skills.length || mcps.length) {
      const strip = document.createElement('div');
      strip.className = 'job-tools';
      for (const s of skills) {
        const pill = document.createElement('span');
        pill.className = 'job-tool-pill k-skill';
        pill.textContent = `skill: ${s}`;
        strip.appendChild(pill);
      }
      for (const m of mcps) {
        const pill = document.createElement('span');
        pill.className = 'job-tool-pill k-mcp';
        pill.textContent = `mcp: ${m}`;
        strip.appendChild(pill);
      }
      card.appendChild(strip);
    }
    const calls = j.tools || [];
    if (calls.length) card.appendChild(toolCallList(calls));
    else {
      const note = noToolsNote(j);
      if (note) card.appendChild(note);
    }
    els.jobsList.appendChild(card);
  }

  if (finished.length && running.length) {
    const h = document.createElement('div');
    h.className = 'list-label';
    h.textContent = 'Earlier';
    els.jobsList.appendChild(h);
  }

  for (const j of finished) {
    const row = document.createElement('div');
    row.className = `job-row ${j.status}`;
    const secs = j.endedAt ? Math.round((j.endedAt - j.startedAt) / 1000) : 0;
    const dur = secs >= 60 ? mmss(secs * 1000) : `${secs}s`;
    const meta =
      j.status === 'error'
        ? `failed · ${dur}`
        : j.status === 'cancelled'
          ? `stopped · ${dur}`
          : `${dur}${j.filesChanged ? ` · ${j.filesChanged} file${j.filesChanged === 1 ? '' : 's'}` : ''}`;
    row.innerHTML = `<span class="job-dot ${j.status}"></span><span class="job-title">${esc(j.title)}</span><span class="job-meta">${esc(meta)}</span>`;
    const target = j.sessionId && state.sessions.find((s) => s.id === j.sessionId);
    if (target) {
      row.classList.add('link');
      row.title = 'Open this chat';
      row.addEventListener('click', async () => {
        soundEngine.playTypePop();
        await openSession(j.sessionId);
      });
    }
    els.jobsList.appendChild(row);
    const calls = j.tools || [];
    if (calls.length) {
      const box = document.createElement('details');
      box.className = 'job-detail';
      const sum = document.createElement('summary');
      sum.textContent = `tools · ${summarizeToolKinds(calls)}`;
      box.append(sum, toolCallList(calls));
      els.jobsList.appendChild(box);
    }
  }
  if (state.activeTab === 'history') renderSessions();
}
export function logRow(entry: AgentLogEntry) {
  const row = document.createElement('div');
  row.className = `log-line ${entry.level || 'info'}`;
  row.innerHTML = `<span class="log-time">${fmtTime(entry.time)}</span><span class="log-tag">${
    LOG_TAGS[entry.level] || 'info'
  }</span><span class="log-text">${esc(entry.text)}</span>`;
  return row;
}
export function renderLiveLogs() {
  els.liveLogList.innerHTML = '';
  if (state.liveLogs.length === 0) {
    els.liveLogList.innerHTML =
      '<div class="log-line diag"><span class="log-text">Waiting for a task. Agent activity streams here.</span></div>';
    return;
  }
  for (const entry of state.liveLogs) els.liveLogList.appendChild(logRow(entry));
  els.liveLogList.scrollTop = els.liveLogList.scrollHeight;
  if (state.inspectorTab === 'proc') refreshInspector();
}
let lastCrystalAt = 0;
export function bindJobs(): void {
  els.btnClearLogs.addEventListener('click', () => {
    state.liveLogs = [];
    renderLiveLogs();
  });
  els.btnTickerLogs.addEventListener('click', () => switchTab('jobs'));
  els.btnTickerStop.addEventListener('click', () => {
    const running = state.jobs.find((j) => j.status === 'running');
    if (running) api.cancelJob(running.id);
  });
  api.onAgentLog((entry) => {
    state.liveLogs.push(entry);
    if (state.liveLogs.length > 200) state.liveLogs.shift();
    pushLiveTimelineLog(entry);
    if (state.activeTab === 'jobs') {
      if (state.liveLogs.length === 1) els.liveLogList.innerHTML = '';
      els.liveLogList.appendChild(logRow(entry));
      els.liveLogList.scrollTop = els.liveLogList.scrollHeight;
      if (state.inspectorTab === 'proc') refreshInspector();
    }
  });
  api.onAgentJobs((updated) => {
    const before = new Map(state.jobs.map((j) => [j.id, j.status]));
    state.jobs = updated || [];
    renderJobs();
    // A finished job leaves a data crystal on the grass (at most one every 10 minutes).
    const finished = state.jobs.some((j) => j.status === 'done' && before.get(j.id) === 'running');
    if (finished && Date.now() - lastCrystalAt > 10 * 60_000) {
      lastCrystalAt = Date.now();
      slime.dropFood('crystal');
    }
  });
  setInterval(() => {
    if (state.jobs.some((j) => j.status === 'running')) renderJobs();
    updateWorkPill();
  }, 1000);
}
