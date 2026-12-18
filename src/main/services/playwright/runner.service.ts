import { spawn, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  PwProfile,
  PwRunRequest,
  PwRunResult,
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
}

interface PwJsonSpec {
  title?: string;
  file?: string;
  ok?: boolean;
  tests?: Array<{
    status?: string;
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
    testTitle: string;
    status: 'passed' | 'failed' | 'skipped';
    filePath: string;
    durationMs: number;
  }>;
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
  const videoPaths: Array<{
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
        const firstTest = spec.tests?.[0];
        const lastResult = firstTest?.results?.[firstTest.results.length - 1];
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

        for (const att of lastResult?.attachments ?? []) {
          if (att.path && (att.contentType === 'video/webm' || att.path.toLowerCase().endsWith('.webm'))) {
            videoPaths.push({
              testTitle: specTitle,
              status: status === 'passed' ? 'passed' : status === 'skipped' ? 'skipped' : 'failed',
              filePath: att.path,
              durationMs
            });
          }
        }

        cases.push({
          title: specTitle,
          file: specFile,
          status,
          durationMs,
          error,
          videoId: null,
          steps: []
        });
      }
    }
    if (Array.isArray(suite.suites)) {
      for (const child of suite.suites) walk(child, file);
    }
  };

  for (const s of report.suites) walk(s, '');
  return { cases, videoPaths };
}

export function parseNodeTestOutput(rawOutput: string, defaultFile: string): PwTestCaseResult[] {
  const cases: PwTestCaseResult[] = [];
  const lines = rawOutput.split(/\r?\n/);
  for (const line of lines) {
    const passMatch = line.match(/^\s*(?:✔|ok \d+ -)\s+(.+?)(?:\s+\(([0-9.]+)ms\))?\s*$/);
    if (passMatch) {
      cases.push({
        title: passMatch[1].trim(),
        file: defaultFile,
        status: 'passed',
        durationMs: passMatch[2] ? Math.round(Number(passMatch[2])) : 0,
        error: null,
        videoId: null,
        steps: []
      });
      continue;
    }
    const failMatch = line.match(/^\s*(?:✖|not ok \d+ -)\s+(.+?)(?:\s+\(([0-9.]+)ms\))?\s*$/);
    if (failMatch) {
      cases.push({
        title: failMatch[1].trim(),
        file: defaultFile,
        status: 'failed',
        durationMs: failMatch[2] ? Math.round(Number(failMatch[2])) : 0,
        error: 'Test failed (see output log)',
        videoId: null,
        steps: []
      });
    }
  }
  return cases;
}

export class PlaywrightRunnerService {
  private readonly artifactsDir: string;
  private readonly authStore: PlaywrightAuthStore;
  private readonly onLog?: (runId: string, text: string) => void;
  private activeChild: ChildProcess | null = null;
  private activeRunId: string | null = null;
  private cancelled = false;
  private readonly videoRegistry = new Map<string, { filePath: string; fileName: string; sizeBytes: number }>();

  constructor(opts: PlaywrightRunnerOptions) {
    this.artifactsDir = path.resolve(opts.artifactsDir);
    this.authStore = opts.authStore;
    this.onLog = opts.onLog;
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

  async run(rawReq: PwRunRequest | unknown): Promise<PwRunResult> {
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

    try {
      /* If no testFile and no project script requested, run direct Web smoke + WebM video recording. */
      if (!req.testFile && !req.useProjectScript && profile && profile.targetType === 'web') {
        return await this.runDirectWebRecording(
          runId,
          req,
          profile,
          tempState?.filePath ?? null,
          runArtifactDir,
          startedAt
        );
      }

      return await this.runSubprocessSuite(runId, req, profile, tempState?.filePath ?? null, runArtifactDir, startedAt);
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
      const browser = await pw.chromium.launch(launchOpts);
      const ctxOpts: Parameters<typeof browser.newContext>[0] = {
        viewport: { width: 1280, height: 720 }
      };
      if (storageStatePath) ctxOpts.storageState = storageStatePath;
      if (videoMode !== 'off') {
        ctxOpts.recordVideo = { dir: artifactDir, size: { width: 1280, height: 720 } };
      }

      const context = await browser.newContext(ctxOpts);
      const page = await context.newPage();
      const consoleErrors: string[] = [];
      page.on('pageerror', (err) => consoleErrors.push(err.message));

      const t0 = Date.now();
      steps.push({ title: `goto ${profile.targetUrl}`, offsetMs: 0, failed: false });
      this.onLog?.(runId, `Navigating to ${profile.targetUrl}...`);

      const resp = await page.goto(profile.targetUrl, {
        waitUntil: 'domcontentloaded',
        timeout: (req.timeoutSec ?? PW_LIMITS.defaultTimeoutSec) * 1000
      });
      const statusCode = resp?.status() ?? 0;
      const title = await page.title().catch(() => '');
      steps.push({
        title: `loaded (${statusCode || 'ok'}) "${title.slice(0, 48)}"`,
        offsetMs: Math.max(100, Date.now() - t0),
        failed: statusCode >= 400
      });
      await page.waitForTimeout(600);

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

      logs.push(`URL: ${profile.targetUrl} (HTTP ${statusCode || 'n/a'})`, `Title: ${title}`);
      if (consoleErrors.length) logs.push(`Page errors:\n${consoleErrors.join('\n')}`);

      const testCase: PwTestCaseResult = {
        title: `Open ${profile.name} (${profile.targetUrl})`,
        file: profile.targetUrl,
        status: failed ? 'failed' : 'passed',
        durationMs,
        error: failed ? redactPlaywrightLog(consoleErrors.join('\n') || `HTTP status ${statusCode}`, 2000) : null,
        videoId,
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
        traceAvailable: false,
        output: redactPlaywrightLog(logs.join('\n'))
      };
    } catch (err) {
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
      MOCHI_PW_HEADED: mode === 'headed' ? '1' : '0'
    };
    if (storageStatePath) env.MOCHI_PW_STORAGE_STATE = storageStatePath;
    if (profile) {
      env.MOCHI_PW_TARGET_URL = profile.targetUrl;
      env.MOCHI_PW_CHANNEL = profile.browserChannel;
    }

    const timeoutMs = (req.timeoutSec ?? PW_LIMITS.defaultTimeoutSec) * 1000;
    const { code, stdout, stderr, timedOut, spawnError } = await this.execProcess(
      runId,
      cmd,
      args,
      req.projectPath,
      env,
      timeoutMs,
      useShell
    );
    const endedAt = Date.now();
    const durationMs = endedAt - startedAt;

    if (this.cancelled) {
      return {
        ok: false,
        runId,
        status: 'cancelled',
        profileId: profile?.id ?? null,
        targetLabel,
        mode,
        videoMode,
        startedAt,
        endedAt,
        durationMs,
        passed: 0,
        failed: 0,
        skipped: 0,
        cases: [],
        videos: [],
        traceAvailable: false,
        output: redactPlaywrightLog(`${stdout}\n${stderr}`.trim()),
        error: 'Run cancelled by user'
      };
    }

    const videos: PwVideoArtifact[] = [];
    const parsedJson = parsePlaywrightJsonReport(stdout);
    let cases: PwTestCaseResult[] = [];

    if (parsedJson) {
      cases = parsedJson.cases;
      for (const vp of parsedJson.videoPaths) {
        const reg = this.registerVideoFile(runId, vp.filePath, vp.testTitle, vp.status, vp.durationMs);
        if (reg) {
          videos.push(reg);
          const matchCase = cases.find((c) => c.title === vp.testTitle && !c.videoId);
          if (matchCase) matchCase.videoId = reg.id;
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
    shell = false
  ): Promise<{ code: number; stdout: string; stderr: string; timedOut: boolean; spawnError: string | null }> {
    return new Promise((resolve) => {
      let stdout = '';
      let stderr = '';
      let timedOut = false;

      const finalArgs = shell ? args.map(quoteForShell) : args;
      let child: ChildProcess;
      try {
        child = spawn(cmd, finalArgs, {
          cwd,
          env,
          shell,
          stdio: ['ignore', 'pipe', 'pipe'],
          windowsHide: true
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        resolve({ code: 1, stdout, stderr: msg, timedOut: false, spawnError: msg });
        return;
      }
      this.activeChild = child;

      const timer = setTimeout(() => {
        timedOut = true;
        if (child.pid) killTree(child.pid);
      }, timeoutMs);

      child.stdout?.on('data', (chunk: Buffer) => {
        const text = chunk.toString('utf8');
        stdout += text;
        if (stdout.length > 200_000) stdout = stdout.slice(-200_000);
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
