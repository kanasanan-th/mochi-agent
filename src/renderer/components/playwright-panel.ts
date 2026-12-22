import type {
  PwBrowserChannel,
  PwLoginState,
  PwProfile,
  PwProgressEntry,
  PwProjectSyncResult,
  PwRunMode,
  PwRunResult,
  PwRuntimeStatus,
  PwTargetType,
  PwTestCaseResult,
  PwVideoMode,
  PwVideoReadResult
} from '../../shared/types/playwright';
import { api } from '../libs/api';
import { iconSvg } from '../libs/icons';
import {
  buildAgentFailurePrompt,
  buildTimeline,
  formatPwDuration,
  formatTimecode,
  summarizeRunCounts
} from '../logic/playwright';
import { els } from '../store/elements';
import { state } from '../store/state';
import { showNotice } from './notice';

export interface PlaywrightPanelCallbacks {
  onRefresh: () => void;
  onOpenBrowserUrl: (url: string) => void;
}

type PwSubTab = 'runner' | 'replay';

let initialized = false;
let boundEvents = false;
let lastProjectPath = '';
let activeSubTab: PwSubTab = 'runner';
let runtimeStatus: PwRuntimeStatus | null = null;
let syncResult: PwProjectSyncResult | null = null;
let profiles: PwProfile[] = [];
let selectedProfileId = '';
let runMode: PwRunMode = 'headless';
let videoMode: PwVideoMode = 'on';
let loginState: PwLoginState = {
  active: false,
  profileId: null,
  profileName: null,
  loginUrl: null,
  channel: null,
  startedAt: null
};
let isRunning = false;
let liveLogText = '';
/* What the current (or last) run did and when, fed by the runner's progress events. */
let progress: PwProgressEntry[] = [];
let progressRunId = '';
let lastResult: PwRunResult | null = null;
let showProfileForm = false;
let selectedVideoId = '';
/* Pictures of failed cases that were opened (a data address per picture), and the ones shown right now. */
const shotImages = new Map<string, string>();
const shotsOpen = new Set<string>();
let videoBlobUrl = '';
let videoLoading = false;
let videoError = '';
let videoSpeedIdx = 1;
const VIDEO_SPEEDS = [0.5, 1, 1.5, 2] as const;

let callbacks: PlaywrightPanelCallbacks = {
  onRefresh: () => {},
  onOpenBrowserUrl: () => {}
};

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text) node.textContent = text;
  return node;
};

function iconBtn(iconName: string, label: string, cls = 'pw-btn sm', size = 12): HTMLButtonElement {
  const btn = el('button', cls);
  btn.type = 'button';
  const ico = el('span', 'pw-ico');
  ico.innerHTML = iconSvg(iconName, size);
  btn.append(ico);
  if (label) btn.append(el('span', '', label));
  return btn;
}

function currentProjectPath(): string {
  return state.settings.project_path || '';
}

function revokeVideoBlob(): void {
  if (videoBlobUrl) {
    URL.revokeObjectURL(videoBlobUrl);
    videoBlobUrl = '';
  }
}

function ensureEventListener(): void {
  if (boundEvents) return;
  boundEvents = true;
  api.onPwEvent((ev) => {
    if (ev.type === 'login') {
      loginState = ev.state;
      if (!ev.state.active) void reloadProfilesOnly();
      callbacks.onRefresh();
    } else if (ev.type === 'log') {
      const line = ev.text.trim().split(/\r?\n/).pop() || '';
      if (line) liveLogText = line.slice(0, 140);
      callbacks.onRefresh();
    } else if (ev.type === 'progress') {
      if (ev.entry.runId !== progressRunId) {
        progressRunId = ev.entry.runId;
        progress = [];
      }
      progress.push(ev.entry);
      if (progress.length > 200) progress.shift();
      /* A run the agent started shows up here too. */
      if (ev.entry.phase !== 'done') isRunning = true;
      callbacks.onRefresh();
    } else if (ev.type === 'result') {
      isRunning = false;
      lastResult = ev.result;
      shotImages.clear();
      shotsOpen.clear();
      if (ev.result.videos.length > 0 && !selectedVideoId) {
        selectedVideoId = ev.result.videos[0].id;
      }
      callbacks.onRefresh();
    }
  });
}

async function reloadProfilesOnly(): Promise<void> {
  const proj = currentProjectPath();
  if (!proj) return;
  profiles = await api.pwListProfiles(proj).catch(() => []);
  if (profiles.length > 0 && !profiles.some((p) => p.id === selectedProfileId)) {
    selectedProfileId = profiles[0].id;
  }
}

export async function refreshPlaywrightData(force = false): Promise<void> {
  ensureEventListener();
  const proj = currentProjectPath();
  if (!force && initialized && proj === lastProjectPath) return;
  initialized = true;
  lastProjectPath = proj;

  const [rt, ls, profs, sync] = await Promise.all([
    api.pwDetectRuntime(proj || undefined).catch(() => null),
    api.pwGetLoginState().catch(() => loginState),
    proj ? api.pwListProfiles(proj).catch(() => []) : Promise.resolve([]),
    proj ? api.pwSyncProject(proj).catch(() => null) : Promise.resolve(null)
  ]);

  runtimeStatus = rt;
  loginState = ls;
  profiles = profs;
  syncResult = sync;
  if (profiles.length > 0 && !profiles.some((p) => p.id === selectedProfileId)) {
    selectedProfileId = profiles[0].id;
  }
  callbacks.onRefresh();
}

/* Shows or hides the picture of a failed case; it is read from the main process the first time. */
async function toggleShot(runId: string, shotId: string): Promise<void> {
  if (shotsOpen.has(shotId)) {
    shotsOpen.delete(shotId);
    callbacks.onRefresh();
    return;
  }
  if (!shotImages.has(shotId)) {
    const res = await api.pwReadShot(runId, shotId).catch(() => null);
    if (!res?.ok || !res.base64) {
      showNotice(res?.error || 'เปิดภาพหน้าจอไม่ได้');
      return;
    }
    shotImages.set(shotId, `data:${res.mime === 'image/jpeg' ? 'image/jpeg' : 'image/png'};base64,${res.base64}`);
  }
  shotsOpen.add(shotId);
  callbacks.onRefresh();
}

async function loadSelectedVideo(runId: string, videoId: string): Promise<void> {
  revokeVideoBlob();
  selectedVideoId = videoId;
  videoLoading = true;
  videoError = '';
  callbacks.onRefresh();

  const res: PwVideoReadResult = await api
    .pwReadVideo(runId, videoId)
    .catch((): PwVideoReadResult => ({ ok: false, error: 'Failed to load video' }));
  videoLoading = false;
  if (!res.ok || !res.base64) {
    videoError = res.error || 'Video unavailable';
    callbacks.onRefresh();
    return;
  }

  try {
    const bin = atob(res.base64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const blob = new Blob([bytes], { type: res.mime || 'video/webm' });
    videoBlobUrl = URL.createObjectURL(blob);
  } catch {
    videoError = 'Failed to decode WebM video stream';
  }
  callbacks.onRefresh();
}

function sendFailureToAgent(result: PwRunResult, failedCase?: PwTestCaseResult | null): void {
  const prompt = buildAgentFailurePrompt(result, failedCase);
  els.chatInput.value = prompt;
  els.chatInput.dispatchEvent(new Event('input', { bubbles: true }));
  els.chatInput.focus();
  showNotice('แทรกสรุปผลการทดสอบที่ไม่ผ่านลงในช่องแชทแล้ว');
}

function selectedProfile(): PwProfile | null {
  return profiles.find((p) => p.id === selectedProfileId) ?? null;
}

async function triggerRun(opts: { testFile?: string | null; useProjectScript?: boolean }): Promise<void> {
  const proj = currentProjectPath();
  if (!proj) {
    showNotice('กรุณาเลือกโฟลเดอร์โปรเจกต์ก่อนรันเทส');
    return;
  }
  if (isRunning) return;

  isRunning = true;
  progress = [];
  progressRunId = '';
  liveLogText = 'Starting Playwright...';
  selectedVideoId = '';
  revokeVideoBlob();
  callbacks.onRefresh();

  const prof = selectedProfile();
  const res = await api
    .pwRun({
      projectPath: proj,
      profileId: prof?.id ?? null,
      testFile: opts.testFile ?? null,
      useProjectScript: Boolean(opts.useProjectScript),
      mode: runMode,
      videoMode
    })
    .catch((err: unknown) => ({
      ok: false,
      runId: 'run_err',
      status: 'error' as const,
      profileId: prof?.id ?? null,
      targetLabel: opts.testFile || prof?.name || '',
      mode: runMode,
      videoMode,
      startedAt: Date.now(),
      endedAt: Date.now(),
      durationMs: 0,
      passed: 0,
      failed: 1,
      skipped: 0,
      cases: [],
      videos: [],
      traceAvailable: false,
      output: '',
      error: err instanceof Error ? err.message : String(err)
    }));

  isRunning = false;
  lastResult = res;
  if (res.videos.length > 0) {
    selectedVideoId = res.videos[0].id;
  }
  callbacks.onRefresh();
}

const PHASE_LABEL: Record<PwProgressEntry['phase'], string> = {
  prepare: 'เตรียม',
  build: 'Build',
  launch: 'เริ่ม',
  test: 'เทส',
  artifacts: 'ผลลัพธ์',
  done: 'จบ'
};

/* "What finished and when": one row per step with its time since the run started. */
function renderTimeline(parent: HTMLElement): void {
  const rows = buildTimeline(progress);
  if (!rows.length) return;
  const list = el('ol', 'pw-timeline');
  list.setAttribute('aria-label', 'ไทม์ไลน์การรัน');
  for (const r of rows) {
    const li = el('li', `pw-tl-row ${r.state}`);
    li.append(
      el('span', 'pw-tl-time pw-mono', `+${formatPwDuration(r.offsetMs)}`),
      el('span', `pw-dot ${r.state === 'done' ? 'ok' : r.state === 'fail' ? 'fail' : 'idle'}`),
      el('span', 'pw-tl-phase', PHASE_LABEL[r.phase]),
      el('span', 'pw-tl-label', r.label)
    );
    if (r.state === 'running') li.append(el('span', 'pw-tl-state', 'กำลังทำ…'));
    else if (r.durationMs !== null && r.durationMs > 0)
      li.append(el('span', 'pw-mono pw-tl-dur', formatPwDuration(r.durationMs)));
    list.append(li);
  }
  if (rows.some((r) => r.source === 'agent')) {
    parent.append(el('div', 'pw-meta', 'เริ่มโดย Agent (Mochi Playwright MCP)'));
  }
  parent.append(list);
}

function renderProfileForm(parent: HTMLElement): void {
  const form = el('form', 'pw-card pw-form');

  const head = el('div', 'pw-sec-row');
  head.append(el('span', 'pw-sec-label', 'New Test Profile'));
  const cancelBtn = iconBtn('close', 'Cancel', 'pw-btn sm');
  cancelBtn.addEventListener('click', () => {
    showProfileForm = false;
    callbacks.onRefresh();
  });
  head.append(cancelBtn);
  form.append(head);

  const nameInput = el('input', 'pw-input');
  nameInput.placeholder = 'Profile name (e.g. staging-admin, local-dev)';
  nameInput.required = true;

  const typeSelect = el('select', 'pw-select');
  typeSelect.innerHTML =
    '<option value="web">Web Application (http/https)</option><option value="electron">Electron Desktop App</option>';

  const targetInput = el('input', 'pw-input');
  targetInput.placeholder = 'http://localhost:3000 (or dist-electron/main.cjs)';
  targetInput.required = true;

  const loginInput = el('input', 'pw-input');
  loginInput.placeholder = 'Login URL (optional, defaults to Target URL)';

  const channelSelect = el('select', 'pw-select');
  const channels: PwBrowserChannel[] = ['msedge', 'chrome', 'chromium'];
  for (const ch of channels) {
    const opt = el('option', '', ch);
    opt.value = ch;
    if (runtimeStatus?.recommendedChannel === ch) opt.selected = true;
    channelSelect.append(opt);
  }

  const saveBtn = iconBtn('check', 'Save Profile', 'pw-btn primary sm');
  saveBtn.type = 'submit';

  form.append(nameInput, typeSelect, targetInput, loginInput, channelSelect, saveBtn);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const proj = currentProjectPath();
    if (!proj) {
      showNotice('กรุณาเลือกโฟลเดอร์โปรเจกต์ก่อน');
      return;
    }
    const res = await api.pwSaveProfile(proj, {
      name: nameInput.value.trim(),
      targetType: typeSelect.value as PwTargetType,
      targetUrl: targetInput.value.trim(),
      loginUrl: loginInput.value.trim() || undefined,
      browserChannel: channelSelect.value as PwBrowserChannel,
      authMode: typeSelect.value === 'web' ? 'session' : 'none'
    });
    if (!res.ok) {
      showNotice(res.error);
      return;
    }
    showProfileForm = false;
    selectedProfileId = res.profile.id;
    await reloadProfilesOnly();
    callbacks.onRefresh();
  });

  parent.append(form);
}

function renderRunnerTab(body: HTMLElement): void {
  const proj = currentProjectPath();
  if (!proj) {
    const empty = el('div', 'pw-empty');
    empty.append(el('strong', '', 'ยังไม่ได้เลือกโฟลเดอร์โปรเจกต์'));
    empty.append(el('span', '', 'เลือกโปรเจกต์ด้านบนเพื่อซิงก์ไฟล์เทสและจัดการ Auth Profile'));
    body.append(empty);
    return;
  }

  /* Runtime warning banner if no browser found */
  if (runtimeStatus && runtimeStatus.availableChannels.length === 0) {
    const errCard = el('div', 'pw-card pw-banner-err');
    const title = el('div', 'pw-banner-title');
    const ico = el('span', 'pw-ico');
    ico.innerHTML = iconSvg('alert', 14);
    title.append(ico, el('span', '', 'ไม่พบ Chrome, Edge หรือ Playwright Chromium ในเครื่อง'));
    errCard.append(title, el('div', 'pw-meta', 'ติดตั้งเบราว์เซอร์หรือรัน npx playwright install chromium เพื่อเริ่มทดสอบ'));
    const recheck = iconBtn('refresh', 'ตรวจหาใหม่', 'pw-btn sm');
    recheck.addEventListener('click', () => void refreshPlaywrightData(true));
    errCard.append(recheck);
    body.append(errCard);
  }

  /* Active Human-in-the-Loop Login Banner */
  if (loginState.active) {
    const card = el('div', 'pw-card pw-banner-login');
    const top = el('div', 'pw-sec-row');
    const title = el('div', 'pw-banner-title');
    const ico = el('span', 'pw-ico');
    ico.innerHTML = iconSvg('lock', 14);
    title.append(ico, el('span', '', `กำลังรอการ Login (${loginState.profileName || ''})`));
    top.append(title, el('span', 'pw-pill warn', 'Headed'));
    card.append(
      top,
      el(
        'div',
        'pw-meta',
        `กรุณากรอกรหัสผ่าน / 2FA ในหน้าต่างเบราว์เซอร์ที่เปิดอยู่ (${loginState.loginUrl || ''}) แล้วกดบันทึกด้านล่าง`
      )
    );
    const actions = el('div', 'pw-row');
    const finishBtn = iconBtn('check', 'ล็อกอินเสร็จแล้ว — บันทึก Session', 'pw-btn primary sm');
    finishBtn.addEventListener('click', async () => {
      const res = await api.pwFinishLogin();
      if (!res.ok) showNotice(res.error);
      else showNotice('บันทึก Session เข้ารหัสเรียบร้อยแล้ว');
      await reloadProfilesOnly();
      callbacks.onRefresh();
    });
    const cancelBtn = iconBtn('close', 'ยกเลิก', 'pw-btn danger sm');
    cancelBtn.addEventListener('click', async () => {
      await api.pwCancelLogin();
      callbacks.onRefresh();
    });
    actions.append(finishBtn, cancelBtn);
    card.append(actions);
    body.append(card);
  }

  /* Running Banner */
  if (isRunning) {
    const runCard = el('div', 'pw-card');
    const top = el('div', 'pw-sec-row');
    const title = el('div', 'pw-banner-title');
    const ico = el('span', 'pw-ico');
    ico.innerHTML = iconSvg('video', 14);
    title.append(ico, el('span', '', videoMode === 'off' ? 'กำลังรัน Playwright...' : 'กำลังรัน Playwright & บันทึกวิดีโอ...'));
    const stopBtn = iconBtn('stop', 'Stop', 'pw-btn danger sm');
    stopBtn.addEventListener('click', () => void api.pwStop());
    top.append(title, stopBtn);
    runCard.append(top, el('div', 'pw-mono pw-meta', liveLogText || 'Running...'));
    renderTimeline(runCard);
    body.append(runCard);
  }

  /* Profile Form or Target & Auth Profile Card */
  if (showProfileForm) {
    renderProfileForm(body);
  } else {
    const profCard = el('div', 'pw-card');
    const head = el('div', 'pw-sec-row');
    const lbl = el('span', 'pw-sec-label');
    const lIco = el('span', 'pw-ico');
    lIco.innerHTML = iconSvg('lock', 12);
    lbl.append(lIco, el('span', '', 'Target & Auth Profile'));
    const addBtn = iconBtn('plus', 'Profile', 'pw-btn sm');
    addBtn.addEventListener('click', () => {
      showProfileForm = true;
      callbacks.onRefresh();
    });
    head.append(lbl, addBtn);
    profCard.append(head);

    if (profiles.length === 0) {
      profCard.append(el('div', 'pw-meta', 'ยังไม่มี Profile — สร้าง Web หรือ Electron Profile เพื่อบันทึก Session และรันเทส'));
    } else {
      const sel = el('select', 'pw-select');
      for (const p of profiles) {
        const opt = el('option', '', `${p.name} · ${p.targetType === 'web' ? 'Web' : 'Electron'} (${p.targetUrl})`);
        opt.value = p.id;
        if (p.id === selectedProfileId) opt.selected = true;
        sel.append(opt);
      }
      sel.addEventListener('change', () => {
        selectedProfileId = sel.value;
        callbacks.onRefresh();
      });
      profCard.append(sel);

      const active = selectedProfile();
      if (active) {
        const meta = el('div', 'pw-meta');
        if (active.targetType === 'web') {
          const pill = el(
            'span',
            active.hasSession ? 'pw-pill ok' : 'pw-pill',
            active.hasSession ? 'Session พร้อมใช้ (safeStorage)' : 'ยังไม่มี Session'
          );
          meta.append(pill);
        } else {
          meta.append(el('span', 'pw-pill', 'Electron App'));
        }
        profCard.append(meta);

        const actions = el('div', 'pw-row');
        if (active.targetType === 'web') {
          const loginBtn = iconBtn('lock', active.hasSession ? 'Login ใหม่' : 'Login', 'pw-btn sm');
          loginBtn.addEventListener('click', async () => {
            const res = await api.pwStartLogin(proj, active.id);
            if (!res.ok) showNotice(res.error);
          });
          const openAppBrowserBtn = iconBtn('globe', 'เปิดใน App Browser', 'pw-btn sm');
          openAppBrowserBtn.title = 'เปิดหน้าเป้าหมายใน Built-in Browser ของ Mochi';
          openAppBrowserBtn.addEventListener('click', () => {
            callbacks.onOpenBrowserUrl(active.targetUrl);
          });
          const smokeBtn = iconBtn('video', 'Record Web Check', 'pw-btn primary sm');
          smokeBtn.disabled = isRunning;
          smokeBtn.addEventListener('click', () => void triggerRun({ testFile: null, useProjectScript: false }));
          actions.append(loginBtn, openAppBrowserBtn, smokeBtn);

          if (active.hasSession) {
            const clearBtn = iconBtn('trash', 'ล้าง Session', 'pw-btn sm');
            clearBtn.addEventListener('click', async () => {
              await api.pwClearSession(proj, active.id);
              await reloadProfilesOnly();
              callbacks.onRefresh();
            });
            actions.append(clearBtn);
          }
        }
        const delBtn = iconBtn('trash', '', 'pw-btn icon-only');
        delBtn.title = 'ลบ Profile นี้';
        delBtn.setAttribute('aria-label', 'Delete profile');
        delBtn.addEventListener('click', async () => {
          await api.pwDeleteProfile(proj, active.id);
          selectedProfileId = '';
          await reloadProfilesOnly();
          callbacks.onRefresh();
        });
        actions.append(delBtn);
        profCard.append(actions);
      }
    }
    body.append(profCard);
  }

  /* Project Test Sync Card */
  const syncCard = el('div', 'pw-card');
  const syncHead = el('div', 'pw-sec-row');
  const syncLbl = el('span', 'pw-sec-label');
  const fIco = el('span', 'pw-ico');
  fIco.innerHTML = iconSvg('folder', 12);
  const count = syncResult?.files.length ?? 0;
  syncLbl.append(fIco, el('span', '', `Synced Project Tests · ${count} ไฟล์`));
  const syncBtn = iconBtn('refresh', 'Sync', 'pw-btn sm');
  syncBtn.addEventListener('click', () => void refreshPlaywrightData(true));
  syncHead.append(syncLbl, syncBtn);
  syncCard.append(syncHead);

  if (syncResult?.e2eScript || syncResult?.configFile) {
    const info = el('div', 'pw-meta');
    if (syncResult.e2eScript) info.append(el('span', 'pw-pill', `npm run ${syncResult.e2eScript}`));
    if (syncResult.configFile) info.append(el('span', 'pw-pill', syncResult.configFile));
    syncCard.append(info);
  }

  /* Run Mode + Video Recording controls */
  const ctrlRow = el('div', 'pw-row');
  const modeSel = el('select', 'pw-select pw-sel-compact');
  modeSel.innerHTML = '<option value="headless">Headless</option><option value="headed">Headed</option>';
  modeSel.value = runMode;
  modeSel.addEventListener('change', () => {
    runMode = modeSel.value as PwRunMode;
  });

  const vidSel = el('select', 'pw-select pw-sel-compact');
  vidSel.innerHTML =
    '<option value="on">Video: Always</option><option value="retain-on-failure">Video: On Fail</option><option value="off">Video: Off</option>';
  vidSel.value = videoMode;
  vidSel.addEventListener('change', () => {
    videoMode = vidSel.value as PwVideoMode;
  });

  ctrlRow.append(modeSel, vidSel);
  if (syncResult?.e2eScript) {
    const runAllBtn = iconBtn('play', 'Run All Synced', 'pw-btn primary sm');
    runAllBtn.disabled = isRunning;
    runAllBtn.addEventListener('click', () => void triggerRun({ useProjectScript: true }));
    ctrlRow.append(runAllBtn);
  }
  syncCard.append(ctrlRow);

  if (!syncResult || syncResult.files.length === 0) {
    const nf = el('div', 'pw-empty');
    nf.append(el('strong', '', 'ไม่พบไฟล์เทส Playwright ในโปรเจกต์'));
    nf.append(el('span', '', 'ระบบค้นหา *.spec.ts, *.e2e.ts และ test/e2e/ ให้โดยอัตโนมัติเมื่อกด Sync'));
    syncCard.append(nf);
  } else {
    const list = el('div', 'pw-sync-list');
    for (const file of syncResult.files.slice(0, 12)) {
      const item = el('div', 'pw-sync-item');
      const left = el('div', 'pw-sync-main');
      left.append(el('span', 'pw-mono pw-sync-path', file.relativePath), el('span', 'pw-tag', file.source));
      const runOne = iconBtn('play', 'Run', 'pw-btn sm');
      runOne.disabled = isRunning;
      runOne.addEventListener('click', () => void triggerRun({ testFile: file.relativePath }));
      item.append(left, runOne);
      list.append(item);
    }
    syncCard.append(list);
  }
  body.append(syncCard);

  /* Latest Results */
  if (lastResult) {
    const resHead = el('div', 'pw-sec-row');
    resHead.append(el('span', 'pw-sec-label', `ผลรันล่าสุด · ${summarizeRunCounts(lastResult)}`));
    if (lastResult.failed > 0 || lastResult.status === 'error') {
      const fixBtn = iconBtn('tools', 'ส่งผลที่ตกให้ Agent แก้', 'pw-btn sm');
      fixBtn.addEventListener('click', () => {
        if (lastResult) sendFailureToAgent(lastResult);
      });
      resHead.append(fixBtn);
    }
    body.append(resHead);

    if (lastResult.error) {
      body.append(el('div', 'pw-err-box', lastResult.error));
    }

    if (!isRunning && progress.length && progressRunId === lastResult.runId) {
      const box = el('details', 'pw-timeline-box');
      box.append(el('summary', '', `ไทม์ไลน์การรัน · ${progress.length} ขั้น`));
      renderTimeline(box);
      body.append(box);
    }

    const list = el('div', 'pw-case-list');
    for (const tc of lastResult.cases) {
      const row = el('div', tc.status === 'failed' || tc.status === 'timedOut' ? 'pw-case fail' : 'pw-case');
      const top = el('div', 'pw-sec-row');
      const nameWrap = el('span', 'pw-case-name');
      nameWrap.append(
        el('span', `pw-dot ${tc.status === 'passed' ? 'ok' : tc.status === 'skipped' ? 'idle' : 'fail'}`),
        el('span', '', tc.title)
      );
      const right = el('div', 'pw-row');
      right.append(el('span', 'pw-mono', formatPwDuration(tc.durationMs)));
      if (tc.videoId && lastResult) {
        const vidId = tc.videoId;
        const runId = lastResult.runId;
        const watchBtn = iconBtn('video', 'Watch', 'pw-btn sm');
        watchBtn.addEventListener('click', () => {
          activeSubTab = 'replay';
          void loadSelectedVideo(runId, vidId);
        });
        right.append(watchBtn);
      }
      if (tc.screenshotId && lastResult) {
        const shotId = tc.screenshotId;
        const runId = lastResult.runId;
        const shotBtn = iconBtn('eye', shotsOpen.has(shotId) ? 'Hide shot' : 'Screenshot', 'pw-btn sm');
        shotBtn.setAttribute('aria-expanded', String(shotsOpen.has(shotId)));
        shotBtn.addEventListener('click', () => void toggleShot(runId, shotId));
        right.append(shotBtn);
      }
      top.append(nameWrap, right);
      row.append(top);
      if (tc.error) row.append(el('div', 'pw-err-box', tc.error));
      const shotSrc = tc.screenshotId && shotsOpen.has(tc.screenshotId) ? shotImages.get(tc.screenshotId) : undefined;
      if (shotSrc) {
        const img = el('img', 'pw-shot') as HTMLImageElement;
        img.src = shotSrc;
        img.alt = `Screenshot of the failed case: ${tc.title}`;
        row.append(img);
      }
      list.append(row);
    }
    body.append(list);
  }
}

function renderReplayTab(body: HTMLElement): void {
  if (!lastResult || lastResult.videos.length === 0) {
    const empty = el('div', 'pw-empty');
    empty.append(el('strong', '', 'ยังไม่มีวิดีโอการทดสอบ (.webm)'));
    empty.append(el('span', '', 'เลือก Video: Always หรือ On Fail แล้วกดรันเทสเพื่อเรนเดอร์วิดีโอ Replay'));
    body.append(empty);
    return;
  }

  const run = lastResult;
  const activeId = selectedVideoId || run.videos[0].id;
  const activeVid = run.videos.find((v) => v.id === activeId) ?? run.videos[0];

  /* Trigger initial load if blob not yet loaded */
  if (!videoBlobUrl && !videoLoading && !videoError) {
    void loadSelectedVideo(run.runId, activeVid.id);
  }

  const topRow = el('div', 'pw-row');
  const sel = el('select', 'pw-select');
  for (const v of run.videos) {
    const opt = el('option', '', `${v.fileName} · ${v.status} (${formatPwDuration(v.durationMs)})`);
    opt.value = v.id;
    if (v.id === activeVid.id) opt.selected = true;
    sel.append(opt);
  }
  sel.addEventListener('change', () => void loadSelectedVideo(run.runId, sel.value));

  const openExtBtn = iconBtn('external', 'Open .webm', 'pw-btn sm');
  openExtBtn.addEventListener('click', async () => {
    const res = await api.pwOpenVideoExternal(run.runId, activeVid.id);
    if (!res.ok) showNotice(res.error || 'เปิดไฟล์วิดีโอไม่สำเร็จ');
  });
  topRow.append(sel, openExtBtn);
  body.append(topRow);

  const playerCard = el('div', 'pw-video-card');
  const videoEl = el('video', 'pw-video');
  videoEl.controls = true;
  videoEl.playsInline = true;
  videoEl.playbackRate = VIDEO_SPEEDS[videoSpeedIdx];

  if (videoLoading) {
    playerCard.append(el('div', 'pw-empty', 'กำลังโหลดวิดีโอ .webm...'));
  } else if (videoError) {
    playerCard.append(el('div', 'pw-err-box', videoError));
  } else if (videoBlobUrl) {
    videoEl.src = videoBlobUrl;
    playerCard.append(videoEl);

    const ctrl = el('div', 'pw-video-ctrl');
    const speedBtn = el('button', 'pw-btn sm', `${VIDEO_SPEEDS[videoSpeedIdx]}x`);
    speedBtn.type = 'button';
    speedBtn.title = 'เปลี่ยนความเร็วในการเล่นวิดีโอ';
    speedBtn.addEventListener('click', () => {
      videoSpeedIdx = (videoSpeedIdx + 1) % VIDEO_SPEEDS.length;
      videoEl.playbackRate = VIDEO_SPEEDS[videoSpeedIdx];
      speedBtn.textContent = `${VIDEO_SPEEDS[videoSpeedIdx]}x`;
    });

    const prof = selectedProfile();
    ctrl.append(speedBtn);
    if (prof && prof.targetType === 'web') {
      const openWebBtn = iconBtn('globe', 'เปิดใน App Browser', 'pw-btn sm');
      openWebBtn.addEventListener('click', () => callbacks.onOpenBrowserUrl(prof.targetUrl));
      ctrl.append(openWebBtn);
    }
    if (run.failed > 0) {
      const sendBtn = iconBtn('tools', 'ส่งให้ Agent', 'pw-btn sm');
      sendBtn.addEventListener('click', () => sendFailureToAgent(run));
      ctrl.append(sendBtn);
    }
    playerCard.append(ctrl);
  }
  body.append(playerCard);

  /* Timestamp bookmarks from matching test case */
  const matchingCase = run.cases.find((c) => c.videoId === activeVid.id) ?? run.cases[0];
  if (matchingCase && matchingCase.steps.length > 0) {
    body.append(el('span', 'pw-sec-label', 'Timestamp ของแต่ละขั้น (คลิกเพื่อกระโดดในวิดีโอ)'));
    const bmList = el('div', 'pw-case-list');
    for (const step of matchingCase.steps) {
      const btn = el('button', step.failed ? 'pw-bm fail' : 'pw-bm');
      btn.type = 'button';
      const left = el('span', 'pw-case-name');
      left.append(el('span', `pw-dot ${step.failed ? 'fail' : 'ok'}`), el('span', '', step.title));
      btn.append(left, el('span', 'pw-mono', formatTimecode(step.offsetMs)));
      btn.addEventListener('click', () => {
        if (videoEl.isConnected && Number.isFinite(step.offsetMs)) {
          videoEl.currentTime = Math.max(0, step.offsetMs / 1000);
          void videoEl.play().catch(() => {});
        }
      });
      bmList.append(btn);
    }
    body.append(bmList);
  }
}

export function renderPlaywrightTab(container: HTMLElement, cbs: PlaywrightPanelCallbacks): void {
  callbacks = cbs;
  ensureEventListener();
  if (!initialized || currentProjectPath() !== lastProjectPath) {
    void refreshPlaywrightData(false);
  }

  /* Subtab bar: Runner & Sync | Video Replay */
  const tabs = el('div', 'pw-subtabs');
  const tabRunner = iconBtn('play', 'Runner & Sync', activeSubTab === 'runner' ? 'pw-subtab active' : 'pw-subtab');
  tabRunner.addEventListener('click', () => {
    activeSubTab = 'runner';
    callbacks.onRefresh();
  });
  const vidCount = lastResult?.videos.length ?? 0;
  const tabReplay = iconBtn(
    'video',
    vidCount > 0 ? `Video Replay (${vidCount})` : 'Video Replay',
    activeSubTab === 'replay' ? 'pw-subtab active' : 'pw-subtab'
  );
  tabReplay.addEventListener('click', () => {
    activeSubTab = 'replay';
    callbacks.onRefresh();
  });
  tabs.append(tabRunner, tabReplay);

  const inner = el('div', 'pw-wrap');
  inner.append(tabs);

  const body = el('div', 'pw-body');
  if (activeSubTab === 'replay') renderReplayTab(body);
  else renderRunnerTab(body);
  inner.append(body);

  container.append(inner);
}
