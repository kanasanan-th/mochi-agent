import { spawn, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  PwProfile,
  PwRunRequest,
  PwProgressEntry,
  PwProgressPhase,
  PwRunResult,
  PwShotArtifact,
  PwShotReadResult,
  PwStepBookmark,
  PwTestCaseResult,
  PwVideoArtifact,
  PwVideoReadResult
} from '../../../shared/types/playwright';
import {
  PW_LIMITS,
  isAllowedWebUrl,
  redactPlaywrightLog,
  resolveInsideProject,
  sniffShotType,
  validateArtifactId,
  validateRunRequest
} from '../../validation/playwright.validation';
import { quoteForShell, resolveBinary, resolveNodeRuntime } from '../../libs/process';
import type { PlaywrightAuthStore, TempStorageStateHandle } from './auth-store.service';
import { syncProjectTests } from './runtime.service';

export interface PlaywrightRunnerOptions {
  artifactsDir: string;
  authStore: PlaywrightAuthStore;
  onLog?: (runId: string, text: string) => void;
  onProgress?: (entry: PwProgressEntry) => void;
}

interface PwJsonSpec {
  title?: string;
  file?: string;
  ok?: boolean;
  tests?: Array<{
    status?: string;
    projectName?: string;
    results?: Array<{
      status?: string;
      duration?: number;
      error?: { message?: string };
      attachments?: Array<{ name?: string; contentType?: string; path?: string }>;
    }>;
  }>;
}

interface PwJsonSuite {
  title?: string;
  file?: string;
  specs?: PwJsonSpec[];
  suites?: PwJsonSuite[];
}

interface PwJsonReport {
  suites?: PwJsonSuite[];
}

function killTree(pid: number): void {
  if (!Number.isInteger(pid) || pid <= 0) return;
  try {
    if (process.platform === 'win32') {
      spawn('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
    } else {
      process.kill(-pid, 'SIGKILL');
    }
  } catch {
    try {
      process.kill(pid, 'SIGKILL');
    } catch {
      /* already exited */
    }
  }
}

export function parsePlaywrightJsonReport(rawOutput: string): {
  cases: PwTestCaseResult[];
  videoPaths: Array<{
    /* Index into `cases`, so a video is matched to its own test even when titles repeat across files. */
    caseIndex: number;
    testTitle: string;
    status: 'passed' | 'failed' | 'skipped';
    filePath: string;
    durationMs: number;
  }>;
  /* A picture of each failed case that has one (paths as the report gave them: checked before use). */
  shotPaths: Array<{ caseIndex: number; testTitle: string; filePath: string }>;
} | null {
  const start = rawOutput.indexOf('{');
  const end = rawOutput.lastIndexOf('}');
  if (start === -1 || end <= start) return null;

  let report: PwJsonReport;
  try {
    report = JSON.parse(rawOutput.slice(start, end + 1)) as PwJsonReport;
  } catch {
    return null;
  }
  if (!Array.isArray(report.suites)) return null;

  const cases: PwTestCaseResult[] = [];
  const shotPaths: Array<{ caseIndex: number; testTitle: string; filePath: string }> = [];
  const videoPaths: Array<{
    caseIndex: number;
    testTitle: string;
    status: 'passed' | 'failed' | 'skipped';
    filePath: string;
    durationMs: number;
  }> = [];

  const walk = (suite: PwJsonSuite, fileFallback: string): void => {
    const file = suite.file || fileFallback;
    if (Array.isArray(suite.specs)) {
      for (const spec of suite.specs) {
        const specTitle = spec.title || 'Unnamed test';
        const specFile = spec.file || file;
        /* One case per project run (chromium, firefox, ...), not only the first. */
        const runs = spec.tests?.length ? spec.tests : [undefined];
        for (const run of runs) {
          const lastResult = run?.results?.[run.results.length - 1];
          const rawStatus = lastResult?.status || (spec.ok ? 'passed' : 'failed');
          const status: PwTestCaseResult['status'] =
            rawStatus === 'passed'
              ? 'passed'
              : rawStatus === 'skipped'
                ? 'skipped'
                : rawStatus === 'timedOut'
                  ? 'timedOut'
                  : 'failed';
          const durationMs = typeof lastResult?.duration === 'number' ? lastResult.duration : 0;
          const error = lastResult?.error?.message ? redactPlaywrightLog(lastResult.error.message, 2000) : null;
          const title = runs.length > 1 && run?.projectName ? `${specTitle} [${run.projectName}]` : specTitle;

          /* The screenshot of a failure: the one named "screenshot" if there is one, else the first picture. */
          if (status === 'failed' || status === 'timedOut') {
            const pics = (lastResult?.attachments ?? []).filter(
              (a) => a.path && (/^image\/(png|jpeg)$/.test(a.contentType ?? '') || /\.(png|jpe?g)$/i.test(a.path))
            );
            const pic = pics.find((a) => a.name === 'screenshot') ?? pics[0];
            if (pic?.path) shotPaths.push({ caseIndex: cases.length, testTitle: title, filePath: pic.path });
          }
          for (const att of lastResult?.attachments ?? []) {
            if (att.path && (att.contentType === 'video/webm' || att.path.toLowerCase().endsWith('.webm'))) {
              videoPaths.push({
                caseIndex: cases.length,
                testTitle: title,
                status: status === 'passed' ? 'passed' : status === 'skipped' ? 'skipped' : 'failed',
                filePath: att.path,
                durationMs
              });
            }
          }

          cases.push({ title, file: specFile, status, durationMs, error, videoId: null, steps: [] });
        }
      }
    }
    if (Array.isArray(suite.suites)) {
      for (const child of suite.suites) walk(child, file);
    }
  };

  for (const s of report.suites) walk(s, '');
  return { cases, videoPaths, shotPaths };
}

/* One line of node:test output -> a finished case, or null when the line is not a result. */
export function parseNodeTestLine(line: string, defaultFile: string): PwTestCaseResult | null {
  const passMatch = line.match(/^\s*(?:✔|ok \d+ -)\s+(.+?)(?:\s+\(([0-9.]+)ms\))?\s*$/);
  if (passMatch) {
    return {
      title: passMatch[1].trim(),
      file: defaultFile,
      status: 'passed',
      durationMs: passMatch[2] ? Math.round(Number(passMatch[2])) : 0,
      error: null,
      videoId: null,
      steps: []
    };
  }
  const failMatch = line.match(/^\s*(?:✖|not ok \d+ -)\s+(.+?)(?:\s+\(([0-9.]+)ms\))?\s*$/);
  if (failMatch) {
    return {
      title: failMatch[1].trim(),
      file: defaultFile,
      status: 'failed',
      durationMs: failMatch[2] ? Math.round(Number(failMatch[2])) : 0,
      error: 'Test failed (see output log)',
      videoId: null,
      steps: []
    };
  }
  return null;
}

export function parseNodeTestOutput(rawOutput: string, defaultFile: string): PwTestCaseResult[] {
  const cases: PwTestCaseResult[] = [];
  for (const line of rawOutput.split(/\r?\n/)) {
    const c = parseNodeTestLine(line, defaultFile);
    if (c) cases.push(c);
  }
  return cases;
}

/* Run folders (videos up to 40 MB each) pile up in userData: remove the old ones. */
export function pruneOldArtifacts(dir: string, maxAgeMs = 7 * 24 * 3600 * 1000, now = Date.now()): number {
  let removed = 0;
  let names: string[] = [];
  try {
    names = fs.readdirSync(dir);
  } catch {
    return 0;
  }
  for (const name of names) {
    if (!/^run_[a-f0-9]+$/.test(name)) continue;
    const full = path.join(dir, name);
    try {
      const st = fs.statSync(full);
      if (st.isDirectory() && now - st.mtimeMs > maxAgeMs) {
        fs.rmSync(full, { recursive: true, force: true });
        removed++;
      }
    } catch {
      /* in use or already gone: try again next start */
    }
  }
  return removed;
}

/* A JSON report is one object printed at the end, so keep far more than the log tail would. */
const MAX_STDOUT_CHARS = 8_000_000;

export class PlaywrightRunnerService {
  private readonly artifactsDir: string;
  private readonly authStore: PlaywrightAuthStore;
  private readonly onLog?: (runId: string, text: string) => void;
  private readonly onProgress?: (entry: PwProgressEntry) => void;
  private source: 'user' | 'agent' = 'user';
  private activeChild: ChildProcess | null = null;
  private activeRunId: string | null = null;
  private activeBrowser: { close(): Promise<void> } | null = null;
  private cancelled = false;
  private readonly videoRegistry = new Map<string, { filePath: string; fileName: string; sizeBytes: number }>();
  private readonly shotRegistry = new Map<
    string,
    { filePath: string; fileName: string; sizeBytes: number; mime: 'image/png' | 'image/jpeg' }
  >();

  constructor(opts: PlaywrightRunnerOptions) {
    this.artifactsDir = path.resolve(opts.artifactsDir);
    this.authStore = opts.authStore;
    this.onLog = opts.onLog;
    this.onProgress = opts.onProgress;
    pruneOldArtifacts(this.artifactsDir);
  }

  private progress(
    runId: string,
    phase: PwProgressPhase,
    label: string,
    state: PwProgressEntry['state'],
    durationMs?: number
  ): void {
    this.onProgress?.({
      runId,
      at: Date.now(),
      phase,
      label: redactPlaywrightLog(label, 160),
      state,
      source: this.source,
      ...(durationMs !== undefined ? { durationMs } : {})
    });
  }

  /* Called when the app quits: stop a running test and close its browser. */
  dispose(): void {
    this.stop();
  }

  isRunning(): boolean {
    return this.activeRunId !== null;
  }

  stop(): { ok: boolean } {
    if (!this.activeRunId) return { ok: false };
    this.cancelled = true;
    if (this.activeChild?.pid) {
      killTree(this.activeChild.pid);
    }
    /* The direct Web run has no child process: closing its browser makes the pending step fail and the run end. */
    if (this.activeBrowser) void this.activeBrowser.close().catch(() => {});
    return { ok: true };
  }

  private registerVideoFile(
    runId: string,
    srcPath: string,
    testTitle: string,
    status: 'passed' | 'failed' | 'skipped',
    durationMs: number
  ): PwVideoArtifact | null {
    try {
      if (!fs.existsSync(srcPath)) return null;
      const stat = fs.statSync(srcPath);
      if (!stat.isFile() || stat.size <= 0 || stat.size > PW_LIMITS.maxVideoBytes) return null;
      const id = `vid_${crypto.randomBytes(6).toString('hex')}`;
      const fileName = path.basename(srcPath);
      this.videoRegistry.set(`${runId}:${id}`, { filePath: path.resolve(srcPath), fileName, sizeBytes: stat.size });
      return { id, fileName, testTitle, status, sizeBytes: stat.size, durationMs };
    } catch {
      return null;
    }
  }

  /* Keeps a screenshot of a failed case: a copy in the run's own folder, so it outlives the project's test-results.
     A path from a test report is only used when it is a real PNG or JPEG inside the project or the run folder. */
  registerShotFile(
    runId: string,
    srcPath: string,
    testTitle: string,
    artifactDir: string,
    allowedRoots: string[],
    count: number
  ): PwShotArtifact | null {
    try {
      if (count >= PW_LIMITS.maxShotsPerRun) return null;
      const real = fs.realpathSync(srcPath);
      const inside = allowedRoots.some((root) => {
        try {
          const rel = path.relative(fs.realpathSync(root), real);
          return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
        } catch {
          return false;
        }
      });
      if (!inside) return null;
      const stat = fs.statSync(real);
      if (!stat.isFile() || stat.size <= 0 || stat.size > PW_LIMITS.maxShotBytes) return null;
      const fd = fs.openSync(real, 'r');
      const head = Buffer.alloc(12);
      try {
        fs.readSync(fd, head, 0, 12, 0);
      } finally {
        fs.closeSync(fd);
      }
      const kind = sniffShotType(head);
      if (!kind) return null;
      const id = `shot_${crypto.randomBytes(6).toString('hex')}`;
      const fileName = `${id}.${kind === 'png' ? 'png' : 'jpg'}`;
      const dest = path.join(artifactDir, fileName);
      fs.copyFileSync(real, dest);
      this.shotRegistry.set(`${runId}:${id}`, {
        filePath: dest,
        fileName,
        sizeBytes: stat.size,
        mime: kind === 'png' ? 'image/png' : 'image/jpeg'
      });
      return { id, fileName, testTitle, sizeBytes: stat.size };
    } catch {
      return null;
    }
  }

  /* The bytes of a screenshot Mochi took itself (the direct web run) are written to the run folder first. */
  registerShotBytes(
    runId: string,
    bytes: Buffer,
    testTitle: string,
    artifactDir: string,
    count: number
  ): PwShotArtifact | null {
    try {
      if (count >= PW_LIMITS.maxShotsPerRun || bytes.length <= 0 || bytes.length > PW_LIMITS.maxShotBytes) return null;
      if (sniffShotType(bytes) !== 'png') return null;
      const id = `shot_${crypto.randomBytes(6).toString('hex')}`;
      const fileName = `${id}.png`;
      const dest = path.join(artifactDir, fileName);
      fs.writeFileSync(dest, bytes);
      this.shotRegistry.set(`${runId}:${id}`, { filePath: dest, fileName, sizeBytes: bytes.length, mime: 'image/png' });
      return { id, fileName, testTitle, sizeBytes: bytes.length };
    } catch {
      return null;
    }
  }

  readShotArtifact(runId: string, shotId: string): PwShotReadResult {
    const rCheck = validateArtifactId(runId);
    const sCheck = validateArtifactId(shotId);
    if (!rCheck.ok || !sCheck.ok) return { ok: false, error: 'Invalid screenshot identifier' };
    const entry = this.shotRegistry.get(`${rCheck.value}:${sCheck.value}`);
    if (!entry || !fs.existsSync(entry.filePath)) return { ok: false, error: 'Screenshot not found' };
    try {
      const buf = fs.readFileSync(entry.filePath);
      if (buf.length > PW_LIMITS.maxShotBytes || !sniffShotType(buf))
        return { ok: false, error: 'Screenshot is not usable' };
      return {
        ok: true,
        mime: entry.mime,
        base64: buf.toString('base64'),
        fileName: entry.fileName,
        sizeBytes: buf.length
      };
    } catch {
      return { ok: false, error: 'Failed to read screenshot' };
    }
  }

  readVideoArtifact(runId: string, videoId: string): PwVideoReadResult {
    const rCheck = validateArtifactId(runId);
    const vCheck = validateArtifactId(videoId);
    if (!rCheck.ok || !vCheck.ok) return { ok: false, error: 'Invalid video identifier' };

    const entry = this.videoRegistry.get(`${rCheck.value}:${vCheck.value}`);
    if (!entry || !fs.existsSync(entry.filePath)) {
      return { ok: false, error: 'Video recording not found' };
    }
    try {
      const stat = fs.statSync(entry.filePath);
      if (stat.size > PW_LIMITS.maxVideoBytes) {
        return { ok: false, error: 'Video file exceeds maximum playback size (40 MB)' };
      }
      const buf = fs.readFileSync(entry.filePath);
      return {
        ok: true,
        mime: 'video/webm',
        base64: buf.toString('base64'),
        fileName: entry.fileName,
        sizeBytes: stat.size
      };
    } catch {
      return { ok: false, error: 'Failed to read video file' };
    }
  }

  getVideoFilePath(runId: string, videoId: string): string | null {
    const rCheck = validateArtifactId(runId);
    const vCheck = validateArtifactId(videoId);
    if (!rCheck.ok || !vCheck.ok) return null;
    const entry = this.videoRegistry.get(`${rCheck.value}:${vCheck.value}`);
    return entry && fs.existsSync(entry.filePath) ? entry.filePath : null;
  }

  async run(rawReq: PwRunRequest | unknown, opts: { source?: 'user' | 'agent' } = {}): Promise<PwRunResult> {
    const startedAt = Date.now();
    const runId = `run_${crypto.randomBytes(6).toString('hex')}`;
    const check = validateRunRequest(rawReq);
    if (!check.ok) {
      return this.errorResult(runId, null, '', 'headless', 'on', startedAt, check.error);
    }
    const req = check.value;

    if (this.activeRunId) {
      return this.errorResult(
        runId,
        req.profileId ?? null,
        '',
        req.mode ?? 'headless',
        req.videoMode ?? 'on',
        startedAt,
        'Another Playwright run is already in progress'
      );
    }

    const profile: PwProfile | null = req.profileId ? this.authStore.getProfile(req.projectPath, req.profileId) : null;
    if (req.profileId && !profile) {
      return this.errorResult(
        runId,
        req.profileId,
        '',
        req.mode ?? 'headless',
        req.videoMode ?? 'on',
        startedAt,
        'Profile not found'
      );
    }

    const runArtifactDir = path.join(this.artifactsDir, runId);
    fs.mkdirSync(runArtifactDir, { recursive: true });

    let tempState: TempStorageStateHandle | null = null;
    if (profile && profile.authMode === 'session' && profile.hasSession) {
      const mat = this.authStore.materializeTempStorageState(req.projectPath, profile.id);
      if (mat.ok) tempState = mat.handle;
    }

    this.activeRunId = runId;
    this.cancelled = false;
    this.source = opts.source ?? 'user';
    this.progress(
      runId,
      'prepare',
      this.source === 'agent' ? 'Agent ขอรันเทส — เตรียมการรัน' : 'เริ่มรัน — เตรียมการรัน',
      'start'
    );

    try {
      /* If no testFile and no project script requested, run direct Web smoke + WebM video recording. */
      const result =
        !req.testFile && !req.useProjectScript && profile && profile.targetType === 'web'
          ? await this.runDirectWebRecording(
              runId,
              req,
              profile,
              tempState?.filePath ?? null,
              runArtifactDir,
              startedAt
            )
          : await this.runSubprocessSuite(runId, req, profile, tempState?.filePath ?? null, runArtifactDir, startedAt);
      const counts = `ผ่าน ${result.passed} · ไม่ผ่าน ${result.failed} · ข้าม ${result.skipped}`;
      this.progress(
        runId,
        'done',
        result.status === 'cancelled'
          ? 'ยกเลิกการรัน'
          : result.error
            ? `จบ: ${result.error.slice(0, 100)}`
            : `จบ: ${counts}`,
        result.ok ? 'done' : 'fail',
        result.durationMs
      );
      return result;
    } finally {
      tempState?.cleanup();
      this.activeChild = null;
      this.activeRunId = null;
      this.cancelled = false;
    }
  }

  private async runDirectWebRecording(
    runId: string,
    req: PwRunRequest,
    profile: PwProfile,
    storageStatePath: string | null,
    artifactDir: string,
    startedAt: number
  ): Promise<PwRunResult> {
    const mode = req.mode ?? 'headless';
    const videoMode = req.videoMode ?? 'on';
    const steps: PwStepBookmark[] = [];
    const logs: string[] = [];
    let browser: import('playwright').Browser | null = null;
    let context: import('playwright').BrowserContext | null = null;

    if (!isAllowedWebUrl(profile.targetUrl)) {
      return this.errorResult(runId, profile.id, profile.name, mode, videoMode, startedAt, 'Invalid target URL');
    }

    try {
      const pw = (await import('playwright')) as typeof import('playwright');
      const launchOpts: Parameters<typeof pw.chromium.launch>[0] = { headless: mode === 'headless' };
      if (profile.browserChannel === 'msedge' || profile.browserChannel === 'chrome') {
        launchOpts.channel = profile.browserChannel;
      }

      this.onLog?.(runId, `Launching ${profile.browserChannel} (${mode})...`);
      this.progress(runId, 'prepare', 'เตรียมการรัน', 'done', Date.now() - startedAt);
      const launchStart = Date.now();
      this.progress(runId, 'launch', `เปิดเบราว์เซอร์ ${profile.browserChannel} (${mode})`, 'start');
      browser = await pw.chromium.launch(launchOpts);
      this.activeBrowser = browser;
      if (this.cancelled) throw new Error('Run cancelled by user');
      const ctxOpts: Parameters<typeof browser.newContext>[0] = {
        viewport: { width: 1280, height: 720 }
      };
      if (storageStatePath) ctxOpts.storageState = storageStatePath;
      if (videoMode !== 'off') {
        ctxOpts.recordVideo = { dir: artifactDir, size: { width: 1280, height: 720 } };
      }

      context = await browser.newContext(ctxOpts);
      const page = await context.newPage();
      const consoleErrors: string[] = [];
      page.on('pageerror', (err) => consoleErrors.push(err.message));

      this.progress(runId, 'launch', 'เบราว์เซอร์พร้อมแล้ว', 'done', Date.now() - launchStart);
      this.progress(runId, 'test', `เปิดหน้า ${profile.targetUrl}`, 'start');
      const t0 = Date.now();
      steps.push({ title: `goto ${profile.targetUrl}`, offsetMs: 0, failed: false });
      this.onLog?.(runId, `Navigating to ${profile.targetUrl}...`);

      const resp = await page.goto(profile.targetUrl, {
        waitUntil: 'domcontentloaded',
        timeout: (req.timeoutSec ?? PW_LIMITS.defaultTimeoutSec) * 1000
      });
      if (this.cancelled) throw new Error('Run cancelled by user');
      const statusCode = resp?.status() ?? 0;
      const title = await page.title().catch(() => '');
      steps.push({
        title: `loaded (${statusCode || 'ok'}) "${title.slice(0, 48)}"`,
        offsetMs: Math.max(100, Date.now() - t0),
        failed: statusCode >= 400
      });
      this.progress(
        runId,
        'test',
        `โหลดหน้าแล้ว (HTTP ${statusCode || 'ok'}) "${title.slice(0, 40)}"`,
        statusCode >= 400 ? 'fail' : 'done',
        Date.now() - t0
      );
      await page.waitForTimeout(600);
      /* Taken before the browser closes; kept only when the run failed. */
      const pageShot = await page.screenshot({ type: 'png', timeout: 5000 }).catch(() => null);

      const videoHandle = page.video();
      await context.close();
      await browser.close();

      const endedAt = Date.now();
      const durationMs = endedAt - startedAt;
      const failed = statusCode >= 400 || consoleErrors.length > 0;

      const videos: PwVideoArtifact[] = [];
      let videoId: string | null = null;
      if (videoHandle) {
        const videoPath = await videoHandle.path().catch(() => '');
        if (videoPath && (videoMode === 'on' || (videoMode === 'retain-on-failure' && failed))) {
          const reg = this.registerVideoFile(
            runId,
            videoPath,
            `${profile.name} (${profile.targetUrl})`,
            failed ? 'failed' : 'passed',
            durationMs
          );
          if (reg) {
            videos.push(reg);
            videoId = reg.id;
          }
        }
      }

      const caseTitle = `Open ${profile.name} (${profile.targetUrl})`;
      const shot = failed && pageShot ? this.registerShotBytes(runId, pageShot, caseTitle, artifactDir, 0) : null;
      logs.push(`URL: ${profile.targetUrl} (HTTP ${statusCode || 'n/a'})`, `Title: ${title}`);
      if (consoleErrors.length) logs.push(`Page errors:\n${consoleErrors.join('\n')}`);

      const testCase: PwTestCaseResult = {
        title: `Open ${profile.name} (${profile.targetUrl})`,
        file: profile.targetUrl,
        status: failed ? 'failed' : 'passed',
        durationMs,
        error: failed ? redactPlaywrightLog(consoleErrors.join('\n') || `HTTP status ${statusCode}`, 2000) : null,
        videoId,
        screenshotId: shot?.id ?? null,
        steps
      };

      return {
        ok: !failed,
        runId,
        status: failed ? 'failed' : 'passed',
        profileId: profile.id,
        targetLabel: profile.name,
        mode,
        videoMode,
        startedAt,
        endedAt,
        durationMs,
        passed: failed ? 0 : 1,
        failed: failed ? 1 : 0,
        skipped: 0,
        cases: [testCase],
        videos,
        screenshots: shot ? [shot] : [],
        traceAvailable: false,
        output: redactPlaywrightLog(logs.join('\n'))
      };
    } catch (err) {
      if (this.cancelled) {
        return this.cancelledResult(runId, profile.id, profile.name, mode, videoMode, startedAt, logs.join('\n'));
      }
      const msg = err instanceof Error ? err.message : String(err);
      return this.errorResult(
        runId,
        profile.id,
        profile.name,
        mode,
        videoMode,
        startedAt,
        redactPlaywrightLog(msg, 2000)
      );
    } finally {
      /* Always release the browser, also when the page failed to load. */
      this.activeBrowser = null;
      await context?.close().catch(() => {});
      await browser?.close().catch(() => {});
    }
  }

  private async runSubprocessSuite(
    runId: string,
    req: PwRunRequest,
    profile: PwProfile | null,
    storageStatePath: string | null,
    artifactDir: string,
    startedAt: number
  ): Promise<PwRunResult> {
    const mode = req.mode ?? 'headless';
    const videoMode = req.videoMode ?? 'on';
    const sync = syncProjectTests(req.projectPath);
    if (!sync.ok) {
      return this.errorResult(
        runId,
        profile?.id ?? null,
        '',
        mode,
        videoMode,
        startedAt,
        sync.error || 'Project not found'
      );
    }

    let cmd: string;
    let args: string[];
    let targetLabel: string;
    let useShell = false;
    let extraEnv: NodeJS.ProcessEnv | null = null;

    if (req.useProjectScript) {
      if (!sync.e2eScript) {
        return this.errorResult(
          runId,
          profile?.id ?? null,
          '',
          mode,
          videoMode,
          startedAt,
          'No e2e test script found in package.json'
        );
      }
      const bin = await resolveBinary('npm');
      if (!bin) {
        return this.errorResult(
          runId,
          profile?.id ?? null,
          `npm run ${sync.e2eScript}`,
          mode,
          videoMode,
          startedAt,
          'npm executable not found in PATH'
        );
      }
      cmd = bin.command;
      args = [...(bin.prefixArgs ?? []), 'run', sync.e2eScript];
      useShell = bin.shell;
      extraEnv = bin.env ?? null;
      targetLabel = `npm run ${sync.e2eScript}`;
    } else if (req.testFile) {
      const fullPath = resolveInsideProject(req.projectPath, req.testFile);
      if (!fullPath || !fs.existsSync(fullPath)) {
        return this.errorResult(
          runId,
          profile?.id ?? null,
          req.testFile,
          mode,
          videoMode,
          startedAt,
          `Test file not found: ${req.testFile}`
        );
      }
      targetLabel = req.testFile;
      if (req.testFile.toLowerCase().endsWith('.e2e.ts') && !sync.hasPlaywrightConfig) {
        const node = await resolveNodeRuntime();
        cmd = node.command;
        args = ['--import', 'tsx', '--test', req.testFile];
        extraEnv = node.env;
      } else {
        const bin = await resolveBinary('npx');
        if (!bin) {
          return this.errorResult(
            runId,
            profile?.id ?? null,
            req.testFile,
            mode,
            videoMode,
            startedAt,
            'npx executable not found in PATH'
          );
        }
        cmd = bin.command;
        args = [...(bin.prefixArgs ?? []), 'playwright', 'test', req.testFile, '--reporter=json'];
        if (mode === 'headed') args.push('--headed');
        useShell = bin.shell;
        extraEnv = bin.env ?? null;
      }
    } else {
      return this.errorResult(
        runId,
        profile?.id ?? null,
        '',
        mode,
        videoMode,
        startedAt,
        'Specify a test file, project script, or Web profile'
      );
    }

    const env: NodeJS.ProcessEnv = {
      ...process.env,
      ...(extraEnv ?? {}),
      MOCHI_PW_VIDEO_DIR: artifactDir,
      MOCHI_PW_VIDEO_MODE: videoMode,
      MOCHI_PW_HEADED: mode === 'headed' ? '1' : '0',
      /* A project whose Playwright config reads this takes a picture when a test fails (see docs/playwright-screenshots.md). */
      MOCHI_PW_SCREENSHOT: 'only-on-failure'
    };
    if (storageStatePath) env.MOCHI_PW_STORAGE_STATE = storageStatePath;
    if (profile) {
      env.MOCHI_PW_TARGET_URL = profile.targetUrl;
      env.MOCHI_PW_CHANNEL = profile.browserChannel;
    }

    const timeoutMs = (req.timeoutSec ?? PW_LIMITS.defaultTimeoutSec) * 1000;
    /* Stop pressed while the binary was being looked up: nothing to kill yet, so do not start at all. */
    if (this.cancelled) {
      return this.cancelledResult(runId, profile?.id ?? null, targetLabel, mode, videoMode, startedAt, '');
    }
    this.progress(runId, 'prepare', `พร้อมรัน: ${targetLabel}`, 'done', Date.now() - startedAt);
    this.progress(runId, 'launch', `เริ่มโปรเซส ${targetLabel}`, 'start');
    const launchedAt = Date.now();
    let sawOutput = false;
    /* Live progress from the output: the build step finishing and each test as it ends. */
    const onLine = (line: string): void => {
      if (!sawOutput) {
        sawOutput = true;
        this.progress(runId, 'launch', 'โปรเซสเริ่มทำงานแล้ว', 'done', Date.now() - launchedAt);
      }
      const built = /Done in (\d+)\s*ms/i.exec(line);
      if (built) {
        this.progress(runId, 'build', `build เสร็จ (${built[1]}ms)`, 'done', Number(built[1]));
        return;
      }
      const c = parseNodeTestLine(line, targetLabel);
      if (c) this.progress(runId, 'test', c.title.slice(0, 90), c.status === 'passed' ? 'done' : 'fail', c.durationMs);
    };
    const { code, stdout, stderr, timedOut, spawnError } = await this.execProcess(
      runId,
      cmd,
      args,
      req.projectPath,
      env,
      timeoutMs,
      useShell,
      onLine
    );
    this.progress(runId, 'artifacts', 'รวบรวมผลและวิดีโอ', 'start');
    const endedAt = Date.now();
    const durationMs = endedAt - startedAt;

    if (this.cancelled) {
      return this.cancelledResult(
        runId,
        profile?.id ?? null,
        targetLabel,
        mode,
        videoMode,
        startedAt,
        `${stdout}\n${stderr}`.trim()
      );
    }

    const videos: PwVideoArtifact[] = [];
    const screenshots: PwShotArtifact[] = [];
    const parsedJson = parsePlaywrightJsonReport(stdout);
    let cases: PwTestCaseResult[] = [];

    if (parsedJson) {
      cases = parsedJson.cases;
      for (const vp of parsedJson.videoPaths) {
        const reg = this.registerVideoFile(runId, vp.filePath, vp.testTitle, vp.status, vp.durationMs);
        if (reg) {
          videos.push(reg);
          const matchCase = cases[vp.caseIndex];
          if (matchCase && !matchCase.videoId) matchCase.videoId = reg.id;
        }
      }
      for (const sp of parsedJson.shotPaths) {
        const shot = this.registerShotFile(
          runId,
          sp.filePath,
          sp.testTitle,
          artifactDir,
          [req.projectPath, artifactDir],
          screenshots.length
        );
        const target = cases[sp.caseIndex];
        if (shot && target) {
          screenshots.push(shot);
          target.screenshotId = shot.id;
        }
      }
    } else {
      cases = parseNodeTestOutput(`${stdout}\n${stderr}`, targetLabel);
    }

    /* Also scan runArtifactDir for any .webm files produced via MOCHI_PW_VIDEO_DIR. */
    try {
      for (const entry of fs.readdirSync(artifactDir)) {
        if (!entry.toLowerCase().endsWith('.webm')) continue;
        const full = path.join(artifactDir, entry);
        if (videos.some((v) => v.fileName === entry)) continue;
        const reg = this.registerVideoFile(runId, full, targetLabel, code === 0 ? 'passed' : 'failed', durationMs);
        if (reg) videos.push(reg);
      }
    } catch {
      /* ignore */
    }

    this.progress(runId, 'artifacts', `พบ ${cases.length} เคส · วิดีโอ ${videos.length} ไฟล์`, 'done');
    const passed = cases.filter((c) => c.status === 'passed').length;
    const failed = cases.filter((c) => c.status === 'failed' || c.status === 'timedOut').length;
    const skipped = cases.filter((c) => c.status === 'skipped').length;
    const isPass = !timedOut && code === 0 && failed === 0;

    return {
      ok: isPass,
      runId,
      status: timedOut ? 'error' : isPass ? 'passed' : 'failed',
      profileId: profile?.id ?? null,
      targetLabel,
      mode,
      videoMode,
      startedAt,
      endedAt,
      durationMs,
      passed,
      failed: failed || (isPass ? 0 : 1),
      skipped,
      cases,
      videos,
      screenshots,
      traceAvailable: false,
      output: redactPlaywrightLog(`${stdout}\n${stderr}`.trim()),
      error: timedOut
        ? `Test run timed out after ${req.timeoutSec ?? PW_LIMITS.defaultTimeoutSec}s`
        : spawnError || undefined
    };
  }

  private execProcess(
    runId: string,
    cmd: string,
    args: string[],
    cwd: string,
    env: NodeJS.ProcessEnv,
    timeoutMs: number,
    shell = false,
    onLine?: (line: string) => void
  ): Promise<{ code: number; stdout: string; stderr: string; timedOut: boolean; spawnError: string | null }> {
    return new Promise((resolve) => {
      let stdout = '';
      let stderr = '';
      let timedOut = false;
      let pending = '';
      /* Calls onLine for every complete line of stdout (chunks can split a line). */
      const feed = (text: string): void => {
        if (!onLine) return;
        pending += text;
        const parts = pending.split(/\r?\n/);
        pending = parts.pop() ?? '';
        if (pending.length > 4000) pending = '';
        for (const line of parts) onLine(line);
      };

      const finalArgs = shell ? args.map(quoteForShell) : args;
      let child: ChildProcess;
      try {
        child = spawn(cmd, finalArgs, {
          cwd,
          env,
          shell,
          stdio: ['ignore', 'pipe', 'pipe'],
          windowsHide: true,
          /* Own process group, so killTree can stop npm, node and the browser together on macOS and Linux. */
          detached: process.platform !== 'win32'
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        resolve({ code: 1, stdout, stderr: msg, timedOut: false, spawnError: msg });
        return;
      }
      this.activeChild = child;
      if (this.cancelled && child.pid) killTree(child.pid);

      const timer = setTimeout(() => {
        timedOut = true;
        if (child.pid) killTree(child.pid);
      }, timeoutMs);

      child.stdout?.on('data', (chunk: Buffer) => {
        const text = chunk.toString('utf8');
        stdout += text;
        feed(text);
        if (stdout.length > MAX_STDOUT_CHARS) stdout = stdout.slice(-MAX_STDOUT_CHARS);
        this.onLog?.(runId, redactPlaywrightLog(text, 400));
      });

      child.stderr?.on('data', (chunk: Buffer) => {
        const text = chunk.toString('utf8');
        stderr += text;
        if (stderr.length > 100_000) stderr = stderr.slice(-100_000);
        this.onLog?.(runId, redactPlaywrightLog(text, 400));
      });

      child.on('error', (err) => {
        clearTimeout(timer);
        resolve({ code: 1, stdout, stderr: `${stderr}\n${err.message}`, timedOut, spawnError: err.message });
      });

      child.on('close', (code) => {
        clearTimeout(timer);
        resolve({ code: code ?? 1, stdout, stderr, timedOut, spawnError: null });
      });
    });
  }

  private cancelledResult(
    runId: string,
    profileId: string | null,
    targetLabel: string,
    mode: PwRunResult['mode'],
    videoMode: PwRunResult['videoMode'],
    startedAt: number,
    output: string
  ): PwRunResult {
    const endedAt = Date.now();
    return {
      ok: false,
      runId,
      status: 'cancelled',
      profileId,
      targetLabel,
      mode,
      videoMode,
      startedAt,
      endedAt,
      durationMs: endedAt - startedAt,
      passed: 0,
      failed: 0,
      skipped: 0,
      cases: [],
      videos: [],
      traceAvailable: false,
      output: redactPlaywrightLog(output),
      error: 'Run cancelled by user'
    };
  }

  private errorResult(
    runId: string,
    profileId: string | null,
    targetLabel: string,
    mode: PwRunResult['mode'],
    videoMode: PwRunResult['videoMode'],
    startedAt: number,
    error: string
  ): PwRunResult {
    const endedAt = Date.now();
    return {
      ok: false,
      runId,
      status: 'error',
      profileId,
      targetLabel,
      mode,
      videoMode,
      startedAt,
      endedAt,
      durationMs: endedAt - startedAt,
      passed: 0,
      failed: 0,
      skipped: 0,
      cases: [],
      videos: [],
      traceAvailable: false,
      output: '',
      error
    };
  }
}
