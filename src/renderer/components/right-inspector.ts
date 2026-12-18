import { buildContextBreakdown } from '../logic/context-breakdown';
import { parseDiff } from '../logic/diff-parse';
import { formatCost, formatTokens } from '../logic/usage-format';
import { currentProvider, modelLabel } from '../context/project';
import { api } from '../libs/api';
import { soundEngine } from '../libs/sound';
import { els, dd } from '../store/elements';
import { state } from '../store/state';
import { fmtTime, folderName } from '../utils/format';
import { showNotice } from './notice';
import { renderPlaywrightTab } from './playwright-panel';
import type { ActivityItem } from '../../shared/types/activity';
import type { ChatMessage, FilePreviewResult, Job, Memory, MessageId } from '../../shared/types/slime-api';

type InspectorTab = 'ctx' | 'proc' | 'diff' | 'env' | 'file' | 'browser' | 'pw';

interface ElectronWebview extends HTMLElement {
  src: string;
  loadURL?: (url: string) => Promise<void> | void;
  canGoBack?: () => boolean;
  canGoForward?: () => boolean;
  goBack?: () => void;
  goForward?: () => void;
  reload?: () => void;
  getURL?: () => string;
}

interface OpenFileTab {
  href: string;
  fileName: string;
  relativePath: string;
  loading: boolean;
  result: FilePreviewResult | null;
}

const INSP_MIN_W = 260;
const INSP_MAX_W = 960;
const INSP_DEFAULT_W = 360;
const INSP_STORAGE_KEY = 'mochi.inspectorWidth';

let inspectorWidth = INSP_DEFAULT_W;
let memoriesCache: Memory[] = [];
let memoriesLoaded = false;
let selectedDiffKey = '';
let selectedDiffText = '';
let diffLoading = false;
const openFiles: OpenFileTab[] = [];
let activeFileHref = '';
let browserUrl = '';
let pendingBrowserUrl = '';
let browserWebview: ElectronWebview | null = null;
let browserWebviewReady = false;
const browserHistory: string[] = [];
let browserHistoryIdx = -1;
let browserNavigatingFromHistory = false;
const expandedJobIds = new Set<number>();
const collapsedJobIds = new Set<number>();

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text) node.textContent = text;
  return node;
};

const secTitle = (title: string, right?: HTMLElement | string): HTMLElement => {
  const bar = el('div', 'insp-sec');
  bar.appendChild(el('span', '', title));
  if (typeof right === 'string') bar.appendChild(el('span', 'insp-sec-r', right));
  else if (right) bar.appendChild(right);
  return bar;
};

const kvRow = (key: string, value: string, valCls = ''): HTMLElement => {
  const row = el('div', 'insp-kv');
  row.append(el('span', 'insp-k', key), el('span', `insp-v ${valCls}`.trim(), value));
  return row;
};

const fmtMs = (ms: number | null): string => {
  if (ms === null || !Number.isFinite(ms)) return '';
  return ms >= 1000 ? `${(ms / 1000).toFixed(1)}s` : `${Math.round(ms)}ms`;
};

const fmtDur = (j: Job): string => {
  const end = j.status === 'running' ? Date.now() : (j.endedAt ?? j.startedAt);
  const secs = Math.max(0, (end - j.startedAt) / 1000);
  return secs >= 60 ? `${Math.floor(secs / 60)}m ${Math.round(secs % 60)}s` : `${secs.toFixed(1)}s`;
};

function latestChanges(): { messageId: MessageId | undefined; changes: NonNullable<ChatMessage['changes']> } | null {
  for (let i = state.currentMessages.length - 1; i >= 0; i--) {
    const m = state.currentMessages[i];
    if (m.changes && m.changes.files?.length) {
      return { messageId: m.id, changes: m.changes };
    }
  }
  return null;
}

function collectToolHistory(): ActivityItem[] {
  const items: ActivityItem[] = [];
  for (const m of state.currentMessages) {
    if (m.activity?.items?.length) items.push(...m.activity.items);
  }
  return items.reverse();
}

async function ensureMemories(): Promise<void> {
  try {
    const res = await api.listMemories();
    memoriesCache = res.items || [];
    memoriesLoaded = true;
  } catch {
    memoriesCache = [];
  }
  if (state.inspectorTab === 'ctx' || state.inspectorTab === 'env') renderInspectorBody();
}

async function loadFileDiff(messageId: MessageId | undefined, filePath: string): Promise<void> {
  const key = `${messageId ?? ''}:${filePath}`;
  if (selectedDiffKey === key) {
    selectedDiffKey = '';
    selectedDiffText = '';
    renderInspectorBody();
    return;
  }
  selectedDiffKey = key;
  selectedDiffText = '';
  diffLoading = true;
  renderInspectorBody();

  if (messageId === undefined) {
    diffLoading = false;
    selectedDiffText = '';
    renderInspectorBody();
    return;
  }
  try {
    const res = await api.diffFile(messageId, filePath);
    selectedDiffText = 'error' in res && res.error ? res.error : ('diff' in res && res.diff) || '';
  } catch {
    selectedDiffText = '';
  } finally {
    diffLoading = false;
    if (state.inspectorTab === 'diff') renderInspectorBody();
  }
}

function renderContextTab(body: HTMLElement): void {
  const mcpMap = state.settings.mcp_on?.[state.settings.provider] || {};
  const enabledMcp = Object.values(mcpMap).filter(Boolean).length;
  const skillsCount = (state.toolsData.skills?.length || 0) + (state.toolsData.commands?.length || 0);
  const breakdown = buildContextBreakdown({
    messages: state.currentMessages,
    attached: state.attached,
    enabledMcpCount: enabledMcp,
    skillsCount,
    memoriesCount: memoriesCache.length
  });

  /* Hero section */
  const heroSec = el('div', 'insp-group');
  heroSec.appendChild(
    secTitle('Context Window', breakdown.pct !== null ? `${breakdown.pct}%` : breakdown.reported ? 'used' : 'est.')
  );
  const hero = el('div', 'insp-hero');
  hero.append(
    el('span', 'insp-hero-num', formatTokens(breakdown.used)),
    el(
      'span',
      'insp-hero-sub',
      breakdown.window
        ? `of ${formatTokens(breakdown.window)} tokens`
        : breakdown.reported
          ? 'tokens used'
          : 'tokens estimated'
    )
  );
  heroSec.appendChild(hero);

  const bar = el('div', 'insp-meter');
  const denom = breakdown.window ?? (breakdown.used > 0 ? breakdown.used : 1);
  for (const b of breakdown.buckets) {
    if (b.tokens <= 0) continue;
    const seg = el('i', `seg-${b.key}`);
    seg.style.width = `${Math.max(1.5, (b.tokens / denom) * 100)}%`;
    seg.title = `${b.label}: ${formatTokens(b.tokens)}`;
    bar.appendChild(seg);
  }
  heroSec.appendChild(bar);
  if (breakdown.free !== null) {
    const freeRow = el('div', 'insp-free');
    freeRow.textContent = `${formatTokens(breakdown.free)} remaining`;
    heroSec.appendChild(freeRow);
  }
  body.append(heroSec, el('div', 'insp-div'));

  /* Breakdown sorted with active consumers first */
  const bkSec = el('div', 'insp-group');
  bkSec.appendChild(secTitle('Breakdown', breakdown.reported ? 'tokens' : 'est.'));
  const bkList = el('div', 'insp-bk-list');
  const sorted = [...breakdown.buckets].sort((a, b) => b.tokens - a.tokens);
  for (const b of sorted) {
    const row = el('div', `insp-bk-row${b.tokens === 0 ? ' zero' : ''}`);
    const left = el('span', 'insp-bk-left');
    left.append(
      el('i', `insp-bdot seg-${b.key}`),
      document.createTextNode(`${b.label}${b.count > 0 ? ` (${b.count})` : ''}`)
    );
    const val = el('span', 'insp-bk-val');
    val.appendChild(document.createTextNode(formatTokens(b.tokens)));
    if (b.pct > 0) val.appendChild(el('span', 'insp-bk-pct', `${b.pct}%`));
    row.append(left, val);
    bkList.appendChild(row);
  }
  bkSec.appendChild(bkList);
  body.append(bkSec, el('div', 'insp-div'));

  /* Runtime telemetry */
  const provider = currentProvider();
  const branch = dd.branch.val?.textContent?.trim() || '-';
  const rtSec = el('div', 'insp-group');
  rtSec.appendChild(secTitle('Runtime', state.settings.mode === 'ask' ? 'Ask' : 'Edit'));
  const kvList = el('div', 'insp-kv-list');
  kvList.append(
    kvRow('Workspace', state.settings.project_path ? folderName(state.settings.project_path) : 'None', 'insp-code'),
    kvRow('Scope', state.settings.scope_path || '.', 'insp-code'),
    kvRow('Branch', branch, 'insp-code accent'),
    kvRow('Agent', `${provider?.name || '-'} · ${modelLabel(provider, state.settings.model)}`),
    kvRow('Effort', state.settings.effort)
  );
  const cost = formatCost(breakdown.costUsd);
  if (cost) kvList.appendChild(kvRow('Est. cost', cost, 'insp-code accent'));
  rtSec.appendChild(kvList);
  body.appendChild(rtSec);
}

function isJobExpanded(job: Job, index: number): boolean {
  if (expandedJobIds.has(job.id)) return true;
  if (collapsedJobIds.has(job.id)) return false;
  return job.status === 'running' || index === 0;
}

function renderProcessTab(body: HTMLElement): void {
  const runningCount = state.jobs.filter((j) => j.status === 'running').length;
  const group = el('div', 'insp-group');

  const clearBtn = el('button', 'insp-mini-btn', 'Clear logs');
  clearBtn.type = 'button';
  clearBtn.addEventListener('click', () => {
    soundEngine.playClick();
    state.liveLogs = [];
    els.liveLogList.innerHTML = '';
    renderInspectorBody();
  });
  group.appendChild(
    secTitle(`Tasks (${runningCount} running · ${state.jobs.length})`, state.liveLogs.length ? clearBtn : undefined)
  );

  if (!state.jobs.length) {
    group.appendChild(el('div', 'insp-empty', 'No tasks yet. Parallel and sequential agent runs will appear here.'));
    body.appendChild(group);
    return;
  }

  const accList = el('div', 'insp-acc-list');
  const ordered = [
    ...state.jobs.filter((j) => j.status === 'running'),
    ...state.jobs.filter((j) => j.status !== 'running')
  ].slice(0, 15);

  ordered.forEach((job, idx) => {
    const open = isJobExpanded(job, idx);
    const acc = el('div', 'insp-acc');

    const head = el('button', 'insp-acc-head');
    head.type = 'button';
    head.setAttribute('aria-expanded', String(open));
    head.append(
      el('span', 'insp-acc-chev', open ? '▾' : '▸'),
      el('span', 'insp-acc-title', `${job.provider} · ${job.title || 'Task'}`),
      el(
        'span',
        `insp-pill ${job.status === 'running' ? 'live' : job.status === 'error' ? 'del' : 'done'}`,
        job.status === 'running' ? fmtDur(job) : job.status
      )
    );
    head.addEventListener('click', () => {
      soundEngine.playClick();
      if (open) {
        expandedJobIds.delete(job.id);
        collapsedJobIds.add(job.id);
      } else {
        collapsedJobIds.delete(job.id);
        expandedJobIds.add(job.id);
      }
      renderInspectorBody();
    });
    acc.appendChild(head);

    if (open) {
      const accBody = el('div', 'insp-acc-body');

      /* Input section */
      const inWrap = el('div', 'insp-io-sec');
      inWrap.append(
        el('div', 'insp-io-label', `Input · ${job.mode || 'edit'} · ${job.effort}`),
        el('div', 'insp-io-box', job.title || '(no prompt title)')
      );
      accBody.appendChild(inWrap);

      /* Output / Stream section */
      const outWrap = el('div', 'insp-io-sec');
      const outHead = el('div', 'insp-io-label-row');
      outHead.appendChild(el('span', 'insp-io-label', 'Output / Stream'));
      if (job.status === 'running') {
        const stop = el('button', 'insp-mini-btn err', 'Stop');
        stop.type = 'button';
        stop.addEventListener('click', () => {
          soundEngine.playClick();
          void api.cancelJob(job.id);
        });
        outHead.appendChild(stop);
      } else {
        outHead.appendChild(el('span', 'insp-sec-r', fmtDur(job)));
      }
      outWrap.appendChild(outHead);

      const jobLogs = state.liveLogs.filter((l) => l.jobId === job.id);
      const outBox = el('div', 'insp-io-box insp-mono');
      outBox.dataset.jobId = String(job.id);
      if (jobLogs.length) {
        for (const l of jobLogs.slice(-30)) {
          const line = el('div', 'insp-log-row');
          line.append(
            el('span', 'insp-log-ts', fmtTime(l.time)),
            el('span', `insp-log-lvl lvl-${l.level}`, `[${l.level}]`),
            el('span', 'insp-log-txt', l.text)
          );
          outBox.appendChild(line);
        }
      } else {
        outBox.textContent = job.lastLog || (job.status === 'running' ? 'Waiting for output...' : 'Completed.');
      }
      outWrap.appendChild(outBox);
      accBody.appendChild(outWrap);
      acc.appendChild(accBody);
    }

    accList.appendChild(acc);
  });

  group.appendChild(accList);
  body.appendChild(group);
}

function renderDiffTab(body: HTMLElement): void {
  const latest = latestChanges();
  const group = el('div', 'insp-group');
  if (!latest) {
    group.appendChild(secTitle('Modified Files', '0'));
    group.appendChild(el('div', 'insp-empty', 'No file changes recorded in this chat yet.'));
    body.appendChild(group);
    return;
  }

  const { messageId, changes } = latest;
  group.appendChild(secTitle(`Modified Files (${changes.total})`, 'Before / After'));

  const accList = el('div', 'insp-acc-list');
  for (const f of changes.files) {
    const key = `${messageId ?? ''}:${f.path}`;
    const open = selectedDiffKey === key;
    const acc = el('div', 'insp-acc');

    const head = el('button', 'insp-acc-head');
    head.type = 'button';
    head.title = f.path;
    head.setAttribute('aria-expanded', String(open));
    const statusChar = f.status === 'added' ? 'A' : f.status === 'deleted' ? 'D' : 'M';
    const name = f.path.split(/[\\/]/).pop() || f.path;
    head.append(
      el('span', 'insp-acc-chev', open ? '▾' : '▸'),
      el('span', `insp-fstat st-${f.status}`, statusChar),
      el('span', 'insp-acc-title insp-mono', name)
    );
    head.addEventListener('click', () => {
      soundEngine.playClick();
      void loadFileDiff(messageId, f.path);
    });
    acc.appendChild(head);

    if (open) {
      const accBody = el('div', 'insp-acc-body compact');
      if (diffLoading) {
        accBody.appendChild(el('div', 'insp-empty', 'Loading diff...'));
      } else {
        const parsed = parseDiff(selectedDiffText);
        if (!parsed.hasText || !parsed.rows.length) {
          accBody.appendChild(el('div', 'insp-empty', selectedDiffText || 'No line diff available for this file.'));
        } else {
          const box = el('div', 'insp-diff-box');
          for (const row of parsed.rows.slice(0, 140)) {
            if (row.type === 'hunk') {
              box.appendChild(el('div', 'insp-diff-hunk', row.text));
            } else {
              const ln = el('div', `insp-diff-row ${row.type}`);
              const prefix = row.type === 'add' ? '+' : row.type === 'del' ? '-' : ' ';
              ln.append(
                el('span', 'insp-ln-no', String(row.oldNo)),
                el('span', 'insp-ln-no', String(row.newNo)),
                el('span', 'insp-ln-txt', `${prefix}${row.text}`)
              );
              box.appendChild(ln);
            }
          }
          accBody.appendChild(box);
        }
      }
      acc.appendChild(accBody);
    }

    accList.appendChild(acc);
  }

  group.appendChild(accList);
  body.appendChild(group);
}

function renderEnvTab(body: HTMLElement): void {
  const history = collectToolHistory();
  const histGroup = el('div', 'insp-group');
  histGroup.appendChild(secTitle(`Used in this chat (${history.length})`, 'History'));

  if (!history.length) {
    histGroup.appendChild(el('div', 'insp-empty', 'No tool, MCP or skill calls recorded in this chat yet.'));
  } else {
    const list = el('div', 'insp-hist-list');
    for (const item of history.slice(0, 40)) {
      const row = el('div', 'insp-hist-item');
      row.appendChild(el('span', `insp-kind kind-${item.kind}`, item.kind));
      const info = el('div', 'insp-hist-info');
      const top = el('div', 'insp-hist-top');
      top.append(el('span', 'insp-hist-name', item.name), el('span', 'insp-hist-ms', fmtMs(item.ms)));
      info.appendChild(top);
      if (item.detail) info.appendChild(el('div', 'insp-hist-detail', item.detail));
      row.appendChild(info);
      list.appendChild(row);
    }
    histGroup.appendChild(list);
  }
  body.append(histGroup, el('div', 'insp-div'));

  /* Compact Environment summary */
  const envGroup = el('div', 'insp-group');
  const mcps = state.toolsData.mcp || [];
  const mcpMap = state.settings.mcp_on?.[state.settings.provider] || {};
  const enabledMcp = mcps.filter((m) => mcpMap[m.name] !== false).length;
  const skillsCount = (state.toolsData.skills?.length || 0) + (state.toolsData.commands?.length || 0);

  envGroup.appendChild(secTitle('Available Environment', 'Ready'));
  const kvList = el('div', 'insp-kv-list');
  kvList.append(
    kvRow('MCP servers', `${enabledMcp} / ${mcps.length} on`, 'insp-code'),
    kvRow('Skills & commands', String(skillsCount), 'insp-code'),
    kvRow('Memories', `${memoriesCache.length} active`, 'insp-code')
  );
  envGroup.appendChild(kvList);

  if (memoriesCache.length) {
    const memList = el('div', 'insp-mem-list');
    for (const mem of memoriesCache) {
      const row = el('div', 'insp-mem-row');
      row.appendChild(el('span', 'insp-mem-txt', mem.text));
      const rm = el('button', 'insp-mini-btn', 'rm');
      rm.type = 'button';
      rm.title = 'Remove memory';
      rm.addEventListener('click', async () => {
        soundEngine.playClick();
        memoriesCache = await api.deleteMemory(mem.id);
        renderInspectorBody();
      });
      row.appendChild(rm);
      memList.appendChild(row);
    }
    envGroup.appendChild(memList);
  }
  body.appendChild(envGroup);
}

function clampInspectorWidth(w: number): number {
  const panelMax = Math.max(INSP_MIN_W, Math.round((els.chatPanel.clientWidth || 720) * 0.8));
  const limit = Math.min(INSP_MAX_W, panelMax);
  return Math.min(limit, Math.max(INSP_MIN_W, Math.round(w)));
}

function applyInspectorWidth(w: number, persist = false): void {
  inspectorWidth = clampInspectorWidth(w);
  els.inspectorPane.style.setProperty('--insp-w', `${inspectorWidth}px`);
  if (persist) {
    try {
      localStorage.setItem(INSP_STORAGE_KEY, String(inspectorWidth));
    } catch {}
  }
}

function createResizeHandle(): HTMLElement {
  const handle = el('div', 'insp-resize');
  handle.setAttribute('role', 'separator');
  handle.setAttribute('aria-orientation', 'vertical');
  handle.setAttribute('aria-label', 'Resize inspector drawer');
  handle.tabIndex = 0;
  handle.title = 'Drag to resize. Double-click to reset width.';

  let startX = 0;
  let startW = inspectorWidth;
  let dragging = false;

  handle.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    dragging = true;
    startX = e.clientX;
    startW = els.inspectorPane.getBoundingClientRect().width || inspectorWidth;
    handle.classList.add('dragging');
    handle.setPointerCapture(e.pointerId);
  });
  handle.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    /* Dragging left widens the right-hand drawer; dragging right narrows it. */
    applyInspectorWidth(startW + (startX - e.clientX), false);
  });
  const finishDrag = (e: PointerEvent) => {
    if (!dragging) return;
    dragging = false;
    handle.classList.remove('dragging');
    try {
      handle.releasePointerCapture(e.pointerId);
    } catch {}
    applyInspectorWidth(inspectorWidth, true);
  };
  handle.addEventListener('pointerup', finishDrag);
  handle.addEventListener('pointercancel', finishDrag);
  handle.addEventListener('dblclick', () => {
    soundEngine.playClick();
    applyInspectorWidth(INSP_DEFAULT_W, true);
  });
  handle.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      applyInspectorWidth(inspectorWidth + 24, true);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      applyInspectorWidth(inspectorWidth - 24, true);
    }
  });
  return handle;
}

function normalizeBrowserUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  let candidate = trimmed;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(candidate)) {
    candidate = /^(?:localhost|127\.0\.0\.1)(?::\d+)?(?:\/|$)/i.test(candidate)
      ? `http://${candidate}`
      : `https://${candidate}`;
  }
  try {
    const u = new URL(candidate);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    return u.toString();
  } catch {
    return null;
  }
}

function safeWebviewCall<T>(fn: (wv: ElectronWebview) => T, fallback: T): T {
  if (!browserWebview || !browserWebview.isConnected || !browserWebviewReady) return fallback;
  try {
    return fn(browserWebview);
  } catch {
    return fallback;
  }
}

function syncBrowserNavButtons(): void {
  const backBtn = els.inspectorPane.querySelector<HTMLButtonElement>('[data-browser-nav="back"]');
  const fwdBtn = els.inspectorPane.querySelector<HTMLButtonElement>('[data-browser-nav="fwd"]');
  if (backBtn) {
    const canBack = safeWebviewCall((w) => Boolean(w.canGoBack?.()), false) || browserHistoryIdx > 0;
    backBtn.disabled = !canBack;
  }
  if (fwdBtn) {
    const canFwd =
      safeWebviewCall((w) => Boolean(w.canGoForward?.()), false) || browserHistoryIdx < browserHistory.length - 1;
    fwdBtn.disabled = !canFwd;
  }
}

function recordBrowserUrl(url: string): void {
  const normalized = normalizeBrowserUrl(url);
  if (!normalized) return;
  browserUrl = normalized;
  const input = els.inspectorPane.querySelector<HTMLInputElement>('.insp-url-input');
  if (input && document.activeElement !== input) input.value = normalized;
  if (browserNavigatingFromHistory) {
    browserNavigatingFromHistory = false;
  } else if (browserHistory[browserHistoryIdx] !== normalized) {
    browserHistory.splice(browserHistoryIdx + 1);
    browserHistory.push(normalized);
    if (browserHistory.length > 50) browserHistory.shift();
    browserHistoryIdx = browserHistory.length - 1;
  }
  syncBrowserNavButtons();
}

function navigateWebview(url: string): void {
  if (!browserWebview) return;
  if (browserWebview.isConnected && browserWebviewReady && browserWebview.loadURL) {
    try {
      void browserWebview.loadURL(url);
      return;
    } catch {}
  }
  browserWebview.src = url;
}

function ensureWebview(url: string): ElectronWebview {
  if (!browserWebview || !browserWebview.isConnected) {
    const wv = document.createElement('webview') as ElectronWebview;
    wv.className = 'insp-webview';
    wv.setAttribute('partition', 'persist:mochi-browser');
    browserWebviewReady = false;
    wv.addEventListener('dom-ready', () => {
      browserWebviewReady = true;
      const cur = safeWebviewCall((w) => w.getURL?.() || '', '');
      if (cur) recordBrowserUrl(cur);
      if (pendingBrowserUrl && pendingBrowserUrl !== cur) {
        const target = pendingBrowserUrl;
        pendingBrowserUrl = '';
        navigateWebview(target);
      }
      syncBrowserNavButtons();
    });
    const onNav = (e: Event) => {
      const eventUrl = (e as Event & { url?: string }).url || safeWebviewCall((w) => w.getURL?.() || '', '');
      if (eventUrl) recordBrowserUrl(eventUrl);
      else syncBrowserNavButtons();
    };
    wv.addEventListener('did-navigate', onNav);
    wv.addEventListener('did-navigate-in-page', onNav);
    wv.addEventListener('did-stop-loading', () => syncBrowserNavButtons());
    browserWebview = wv;
    if (url) wv.src = url;
    return wv;
  }
  if (url && pendingBrowserUrl) {
    const target = pendingBrowserUrl;
    pendingBrowserUrl = '';
    navigateWebview(target);
  }
  return browserWebview;
}

function renderFileViewerTab(body: HTMLElement): void {
  body.classList.add('insp-body-ide');
  if (!openFiles.length) {
    const empty = el('div', 'insp-ide-empty');
    empty.append(
      el('strong', '', 'No file open'),
      el('p', 'muted', 'Click any file link in chat (e.g. sass.json) to view it right here like VS Code.')
    );
    body.appendChild(empty);
    return;
  }

  /* VS Code-style open file tabs */
  const strip = el('div', 'insp-ed-tabs');
  strip.setAttribute('role', 'tablist');
  for (const f of openFiles) {
    const tab = el('div', `insp-ed-tab${f.href === activeFileHref ? ' active' : ''}`);
    const label = el('button', 'insp-ed-tab-btn', f.fileName);
    label.type = 'button';
    label.title = f.relativePath || f.href;
    label.addEventListener('click', () => {
      soundEngine.playClick();
      activeFileHref = f.href;
      renderInspectorBody();
    });
    const closeBtn = el('button', 'insp-ed-tab-x', '×');
    closeBtn.type = 'button';
    closeBtn.title = `Close ${f.fileName}`;
    closeBtn.setAttribute('aria-label', `Close ${f.fileName}`);
    closeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const idx = openFiles.findIndex((x) => x.href === f.href);
      if (idx !== -1) openFiles.splice(idx, 1);
      if (activeFileHref === f.href) {
        activeFileHref = openFiles[Math.max(0, idx - 1)]?.href || '';
      }
      renderInspectorBody();
    });
    tab.append(label, closeBtn);
    strip.appendChild(tab);
  }
  body.appendChild(strip);

  const cur = openFiles.find((f) => f.href === activeFileHref) || openFiles[0];
  if (!cur) return;

  if (cur.loading) {
    const load = el('div', 'insp-ide-empty');
    load.append(el('div', 'prod-skel'), el('div', 'prod-skel short'));
    body.appendChild(load);
    return;
  }

  if (!cur.result || !cur.result.ok) {
    const err = el('div', 'insp-ide-empty');
    err.append(
      el('strong', '', 'Could not preview file'),
      el('p', 'muted', cur.result && !cur.result.ok ? cur.result.error : 'Unknown error')
    );
    const ext = el('button', 'btn mini', 'Open External ↗');
    ext.type = 'button';
    ext.addEventListener('click', () => {
      void api.openProjectFile(cur.href, state.settings.project_path || '').then((r) => {
        if (!r?.ok) showNotice(r?.error || 'Could not open file externally');
      });
    });
    err.appendChild(ext);
    body.appendChild(err);
    return;
  }

  const preview = cur.result;
  const subbar = el('div', 'insp-subbar');
  const crumb = el(
    'span',
    'insp-crumb',
    `${preview.relativePath} · ${preview.lineCount} lines${preview.truncated ? ' (truncated)' : ''}`
  );
  crumb.title = preview.relativePath;

  const actions = el('div', 'insp-subbar-actions');
  const copyBtn = el('button', 'insp-mini-btn', 'Copy');
  copyBtn.type = 'button';
  copyBtn.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(preview.content);
      copyBtn.textContent = 'Copied';
      setTimeout(() => {
        copyBtn.textContent = 'Copy';
      }, 1200);
    } catch {}
  });
  const extBtn = el('button', 'insp-mini-btn', 'External ↗');
  extBtn.type = 'button';
  extBtn.title = 'Open in system editor / VS Code';
  extBtn.addEventListener('click', () => {
    void api.openProjectFile(cur.href, state.settings.project_path || '').then((r) => {
      if (!r?.ok) showNotice(r?.error || 'Could not open file externally');
    });
  });
  actions.append(copyBtn, extBtn);
  subbar.append(crumb, actions);
  body.appendChild(subbar);

  const codeBox = el('div', 'insp-code');
  const lines = preview.content.split(/\r?\n/);
  let firstHighlight: HTMLElement | null = null;
  for (let i = 0; i < lines.length; i += 1) {
    const ln = i + 1;
    const isHl =
      preview.startLine !== null && preview.endLine !== null && ln >= preview.startLine && ln <= preview.endLine;
    const row = el('div', `insp-code-line${isHl ? ' hl' : ''}`);
    row.append(el('span', 'insp-ln', String(ln)), el('span', 'insp-lc', lines[i]));
    if (isHl && !firstHighlight) firstHighlight = row;
    codeBox.appendChild(row);
  }
  body.appendChild(codeBox);
  if (firstHighlight) {
    requestAnimationFrame(() => firstHighlight?.scrollIntoView({ block: 'center' }));
  }
}

function renderBrowserTab(body: HTMLElement): void {
  body.classList.add('insp-body-ide');
  const bar = el('form', 'insp-urlbar');

  const input = el('input', 'insp-url-input');
  input.type = 'text';
  input.value = browserUrl;
  input.placeholder = 'Enter URL (e.g. localhost:3000 or https://...)';
  input.setAttribute('aria-label', 'Built-in browser URL');

  const backBtn = el('button', 'insp-mini-btn', '←');
  backBtn.type = 'button';
  backBtn.title = 'Back';
  backBtn.dataset.browserNav = 'back';
  backBtn.setAttribute('aria-label', 'Back');
  backBtn.addEventListener('click', () => {
    soundEngine.playClick();
    if (safeWebviewCall((w) => Boolean(w.canGoBack?.()), false)) {
      browserNavigatingFromHistory = true;
      if (browserHistoryIdx > 0) browserHistoryIdx -= 1;
      safeWebviewCall((w) => w.goBack?.(), undefined);
      syncBrowserNavButtons();
      return;
    }
    if (browserHistoryIdx > 0) {
      browserNavigatingFromHistory = true;
      browserHistoryIdx -= 1;
      const prev = browserHistory[browserHistoryIdx];
      browserUrl = prev;
      input.value = prev;
      navigateWebview(prev);
      syncBrowserNavButtons();
    }
  });

  const fwdBtn = el('button', 'insp-mini-btn', '→');
  fwdBtn.type = 'button';
  fwdBtn.title = 'Forward';
  fwdBtn.dataset.browserNav = 'fwd';
  fwdBtn.setAttribute('aria-label', 'Forward');
  fwdBtn.addEventListener('click', () => {
    soundEngine.playClick();
    if (safeWebviewCall((w) => Boolean(w.canGoForward?.()), false)) {
      browserNavigatingFromHistory = true;
      if (browserHistoryIdx < browserHistory.length - 1) browserHistoryIdx += 1;
      safeWebviewCall((w) => w.goForward?.(), undefined);
      syncBrowserNavButtons();
      return;
    }
    if (browserHistoryIdx < browserHistory.length - 1) {
      browserNavigatingFromHistory = true;
      browserHistoryIdx += 1;
      const next = browserHistory[browserHistoryIdx];
      browserUrl = next;
      input.value = next;
      navigateWebview(next);
      syncBrowserNavButtons();
    }
  });

  const relBtn = el('button', 'insp-mini-btn', '↻');
  relBtn.type = 'button';
  relBtn.title = 'Reload';
  relBtn.setAttribute('aria-label', 'Reload');
  relBtn.addEventListener('click', () => {
    soundEngine.playClick();
    if (safeWebviewCall((w) => Boolean(w.reload), false)) {
      safeWebviewCall((w) => w.reload?.(), undefined);
    } else if (browserUrl) {
      navigateWebview(browserUrl);
    }
  });

  const goBtn = el('button', 'btn mini primary', 'Go');
  goBtn.type = 'submit';

  const extBtn = el('button', 'insp-mini-btn', '↗');
  extBtn.type = 'button';
  extBtn.title = 'Open in system browser';
  extBtn.setAttribute('aria-label', 'Open in system browser');
  extBtn.addEventListener('click', () => {
    soundEngine.playClick();
    const live = safeWebviewCall((w) => w.getURL?.() || '', '');
    const target = normalizeBrowserUrl(live || input.value || browserUrl);
    if (!target) {
      showNotice('Enter or open a valid http(s) URL first.');
      return;
    }
    void api
      .openExternal(target)
      .then((ok) => {
        if (ok) {
          let label = target;
          try {
            label = new URL(target).hostname || target;
          } catch {}
          showNotice(`เปิดในเบราว์เซอร์ภายนอกแล้ว: ${label}`);
        } else {
          showNotice('ไม่สามารถเปิด URL ในเบราว์เซอร์ภายนอกได้');
        }
      })
      .catch(() => showNotice('ไม่สามารถเปิด URL ในเบราว์เซอร์ภายนอกได้'));
  });

  bar.addEventListener('submit', (e) => {
    e.preventDefault();
    const target = normalizeBrowserUrl(input.value);
    if (!target) {
      showNotice('Only http:// and https:// URLs are allowed in Built-in Browser.');
      return;
    }
    browserUrl = target;
    pendingBrowserUrl = target;
    input.value = target;
    renderInspectorBody();
  });

  bar.append(backBtn, fwdBtn, relBtn, input, goBtn, extBtn);
  body.appendChild(bar);

  if (!browserUrl) {
    const empty = el('div', 'insp-ide-empty');
    empty.append(
      el('strong', '', 'Built-in Browser'),
      el('p', 'muted', 'Click any http(s) link in chat or type a URL above (e.g. localhost:3000) to preview it here.')
    );
    body.appendChild(empty);
    syncBrowserNavButtons();
    return;
  }

  const wv = ensureWebview(browserUrl);
  body.appendChild(wv);
  syncBrowserNavButtons();
}

function activeProjectPath(): string {
  if (state.settings.project_path) return state.settings.project_path;
  const sess = state.sessions.find((s) => s.id === state.settings.active_session_id);
  return sess?.project_path || '';
}

function sessionProjectPath(): string {
  const sess = state.sessions.find((s) => s.id === state.settings.active_session_id);
  return sess?.project_path || '';
}

export async function openFileInInspector(href: string): Promise<void> {
  const cleanHref = href.trim();
  if (!cleanHref) return;
  const guessName = cleanHref.split('#')[0].split(/[\\/]/).pop() || cleanHref;
  let tab = openFiles.find((f) => f.href === cleanHref);
  if (!tab) {
    tab = { href: cleanHref, fileName: guessName, relativePath: cleanHref, loading: true, result: null };
    openFiles.push(tab);
    if (openFiles.length > 10) openFiles.shift();
  } else {
    tab.loading = true;
  }
  activeFileHref = cleanHref;
  if (inspectorWidth < 440) applyInspectorWidth(440, false);
  state.inspectorTab = 'file';
  renderInspectorBody();

  try {
    const primary = activeProjectPath();
    let res = await api.readProjectFilePreview(cleanHref, primary);
    /* When viewing an older chat from a different project, retry against that session's project folder. */
    const sessProj = sessionProjectPath();
    if (!res.ok && sessProj && sessProj !== primary) {
      const retry = await api.readProjectFilePreview(cleanHref, sessProj);
      if (retry.ok) res = retry;
    }
    tab.result = res;
    if (res.ok) {
      tab.fileName = res.fileName;
      tab.relativePath = res.relativePath;
    }
  } catch {
    tab.result = { ok: false, error: 'Could not read file preview.' };
  } finally {
    tab.loading = false;
    if (state.inspectorTab === 'file') renderInspectorBody();
  }
}

export function openUrlInInspector(url: string): void {
  const normalized = normalizeBrowserUrl(url);
  if (!normalized) {
    showNotice('Only http:// and https:// URLs can open in Built-in Browser.');
    return;
  }
  browserUrl = normalized;
  pendingBrowserUrl = normalized;
  if (inspectorWidth < 480) applyInspectorWidth(480, false);
  state.inspectorTab = 'browser';
  renderInspectorBody();
}

export function renderInspectorBody(): void {
  const tab = state.inspectorTab;
  const open = tab !== null;
  els.inspectorPane.classList.toggle('hidden', !open);
  els.inspectorScrim.classList.toggle('hidden', !open);

  const runningCount = state.jobs.filter((j) => j.status === 'running').length;
  els.irProcDot.classList.toggle('hidden', runningCount === 0);
  els.irDiffDot.classList.toggle('hidden', !latestChanges());

  els.inspectorRail.querySelectorAll<HTMLButtonElement>('[data-insp]').forEach((b) => {
    const active = b.dataset.insp === tab;
    b.classList.toggle('active', active);
    b.setAttribute('aria-pressed', String(active));
  });

  if (!open) return;

  const titles: Record<InspectorTab, string> = {
    ctx: 'Context',
    proc: 'Process & Stream',
    diff: 'Snapshot Diff',
    env: 'Tool & Skill History',
    file: 'File Viewer',
    browser: 'Built-in Browser',
    pw: 'Playwright Tests'
  };

  /* Keep the live <webview> mounted when unrelated refreshInspector() calls happen while browsing. */
  if (tab === 'browser' && els.inspectorPane.dataset.activeTab === 'browser' && browserWebview?.isConnected) {
    if (pendingBrowserUrl) {
      const target = pendingBrowserUrl;
      pendingBrowserUrl = '';
      navigateWebview(target);
      const input = els.inspectorPane.querySelector<HTMLInputElement>('.insp-url-input');
      if (input) input.value = target;
    }
    syncBrowserNavButtons();
    return;
  }
  els.inspectorPane.dataset.activeTab = tab;

  /* Preserve scroll position of the inspector body and each job's stream box across live updates. */
  const prevBody = els.inspectorPane.querySelector<HTMLElement>('.insp-body');
  const prevBodyTop = prevBody ? prevBody.scrollTop : 0;
  const prevBoxScroll = new Map<string, { top: number; atBottom: boolean }>();
  els.inspectorPane.querySelectorAll<HTMLElement>('.insp-io-box[data-job-id]').forEach((box) => {
    const id = box.dataset.jobId;
    if (!id) return;
    const atBottom = box.scrollHeight - box.clientHeight - box.scrollTop < 16;
    prevBoxScroll.set(id, { top: box.scrollTop, atBottom });
  });

  els.inspectorPane.replaceChildren();
  const head = el('div', 'insp-head');
  head.appendChild(el('span', 'insp-title', titles[tab]));
  const close = el('button', 'icon-btn insp-close', '✕');
  close.type = 'button';
  close.title = 'Close inspector';
  close.setAttribute('aria-label', 'Close inspector');
  close.addEventListener('click', () => setInspectorTab(null));
  head.appendChild(close);

  const body = el('div', 'insp-body');
  if (tab === 'ctx') renderContextTab(body);
  else if (tab === 'proc') renderProcessTab(body);
  else if (tab === 'diff') renderDiffTab(body);
  else if (tab === 'file') renderFileViewerTab(body);
  else if (tab === 'browser') renderBrowserTab(body);
  else if (tab === 'pw')
    renderPlaywrightTab(body, {
      onRefresh: () => {
        if (state.inspectorTab === 'pw') renderInspectorBody();
      },
      onOpenBrowserUrl: (url) => openUrlInInspector(url)
    });
  else renderEnvTab(body);

  els.inspectorPane.append(createResizeHandle(), head, body);

  if (prevBodyTop > 0) body.scrollTop = prevBodyTop;
  body.querySelectorAll<HTMLElement>('.insp-io-box[data-job-id]').forEach((box) => {
    const saved = box.dataset.jobId ? prevBoxScroll.get(box.dataset.jobId) : null;
    if (!saved) return;
    box.scrollTop = saved.atBottom ? box.scrollHeight : saved.top;
  });
}

export function setInspectorTab(tab: InspectorTab | null): void {
  state.inspectorTab = tab;
  if ((tab === 'ctx' || tab === 'env') && !memoriesLoaded) void ensureMemories();
  renderInspectorBody();
}

export function refreshInspector(): void {
  renderInspectorBody();
}

export function bindRightInspector(): void {
  try {
    const saved = Number(localStorage.getItem(INSP_STORAGE_KEY));
    if (Number.isFinite(saved) && saved >= INSP_MIN_W) inspectorWidth = saved;
  } catch {}
  applyInspectorWidth(inspectorWidth, false);
  els.inspectorRail.querySelectorAll<HTMLButtonElement>('[data-insp]').forEach((btn) => {
    btn.addEventListener('click', () => {
      soundEngine.playClick();
      const target = btn.dataset.insp as InspectorTab;
      setInspectorTab(state.inspectorTab === target ? null : target);
    });
  });
  els.inspectorScrim.addEventListener('click', () => setInspectorTab(null));
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && state.inspectorTab !== null) setInspectorTab(null);
  });
  renderInspectorBody();
}
