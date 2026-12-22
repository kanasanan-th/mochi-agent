import { execFile, spawn } from 'child_process';
import { markTiming } from './job-timing';
import type { ChildProcess, SpawnOptions } from 'child_process';
import fs from 'fs';
import path from 'path';
import type { NodeRuntime, ResolvedBinary, RunProcessOptions, RunResult } from '../types/chat.types';
import { activeProcesses, jobsList } from '../services/chat/jobs.service';

export const binCache = new Map<string, ResolvedBinary | null>();

export function stripAnsi(str: unknown): string {
  return String(str || '').replace(
    // eslint-disable-next-line no-control-regex
    /[\u001b\u009b][[()#;?]*(?:[0-9]{1,4}(?:;[0-9]{0,4})*)?[0-9A-ORZcf-nqry=><]/g,
    ''
  );
}

export function clip(text: unknown, max = 110): string {
  const t = String(text || '')
    .replace(/\s+/g, ' ')
    .trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

// ---------------------------------------------------------------------------
/* Binary resolution. npm shims on Windows are .cmd/.ps1 files that cannot be
   spawned without a shell, while real .exe files can (and are safer, because
   arguments are then passed untouched). */
// ---------------------------------------------------------------------------
/* npm installs CLIs on Windows as .cmd wrappers around a Node script. Running a
   .cmd needs cmd.exe, which re-parses every argument (quotes, %VAR%, &, |,
   newlines), so user text could break out of its argument. Instead the wrapper
   is read and the Node script is started directly, with no shell involved. */
export function parseNpmCmdShim(cmdPath: string): string | null {
  try {
    const text = fs.readFileSync(cmdPath, 'utf8');
    /* A Node script first (the wrapper also names node.exe itself, which is
       only the runtime); otherwise a native .exe shipped by the package. */
    const candidates = [
      ...[...text.matchAll(/"%~?dp0%?\\([^"%]+\.(?:c?js|mjs))"/gi)].map((m) => m[1]),
      ...[...text.matchAll(/"%~?dp0%?\\([^"%]+\.exe)"/gi)].map((m) => m[1]).filter((p) => !/^node\.exe$/i.test(p))
    ];
    for (const rel of candidates) {
      const target = path.join(path.dirname(cmdPath), rel);
      if (fs.existsSync(target)) return target;
    }
    return null;
  } catch {
    return null;
  }
}

let nodeRuntime: NodeRuntime | null = null;
export function resolveNodeRuntime(): Promise<NodeRuntime> {
  if (nodeRuntime) return Promise.resolve(nodeRuntime);
  return new Promise((resolve) => {
    execFile('where.exe', ['node'], { timeout: 4000, windowsHide: true }, (err, stdout) => {
      const exe =
        !err && stdout
          ? stdout
              .split(/\r?\n/)
              .map((l) => l.trim())
              .find((l) => /\.exe$/i.test(l))
          : null;
      // Without a Node install, Electron itself can run the script as Node.
      const runtime: NodeRuntime = exe
        ? { command: exe, env: null }
        : { command: process.execPath, env: { ELECTRON_RUN_AS_NODE: '1' } };
      nodeRuntime = runtime;
      resolve(runtime);
    });
  });
}

export function resolveBinary(name: string): Promise<ResolvedBinary | null> {
  if (binCache.has(name)) return Promise.resolve(binCache.get(name) ?? null);

  return new Promise((resolve) => {
    const checker = process.platform === 'win32' ? 'where.exe' : 'which';
    execFile(checker, [name], { timeout: 4000, windowsHide: true }, (err, stdout) => {
      if (err || !stdout || !stdout.trim()) {
        resolve(null);
        return;
      }
      const lines = stdout
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);

      const finish = (result: ResolvedBinary) => {
        binCache.set(name, result);
        resolve(result);
      };

      if (process.platform !== 'win32') {
        finish({ name, path: lines[0], command: lines[0], shell: false });
        return;
      }
      const exe = lines.find((l) => /\.(exe|com)$/i.test(l));
      if (exe) {
        finish({ name, path: exe, command: exe, shell: false });
        return;
      }
      const cmd = lines.find((l) => /\.(cmd|bat)$/i.test(l));
      const script = cmd ? parseNpmCmdShim(cmd) : null;
      if (cmd && script && /\.exe$/i.test(script)) {
        finish({ name, path: cmd, command: script, shell: false });
        return;
      }
      if (cmd && script) {
        void resolveNodeRuntime().then((node) =>
          finish({ name, path: cmd, command: node.command, prefixArgs: [script], env: node.env, shell: false })
        );
        return;
      }
      // Last resort: an unknown wrapper that only cmd.exe can run.
      finish({ name, path: cmd || lines[0], command: name, shell: true });
    });
  });
}

export function quoteForShell(arg: unknown): string {
  const s = String(arg);
  if (!/[\s"&|<>^%]/.test(s) && s.length > 0) return s;
  return `"${s.replace(/"/g, '\\"')}"`;
}

export function spawnBinary(bin: ResolvedBinary, args: string[], options: SpawnOptions): ChildProcess {
  const finalArgs = bin.shell ? args.map(quoteForShell) : [...(bin.prefixArgs || []), ...args];
  return spawn(bin.command, finalArgs, {
    ...options,
    env: bin.env ? { ...process.env, ...bin.env } : process.env,
    shell: bin.shell,
    windowsHide: true
  });
}

// Text that cmd.exe would interpret instead of passing through unchanged.
export const SHELL_UNSAFE = /["%!^&|<>\r\n]/;

export function killProcessTree(child: ChildProcess): void {
  try {
    if (process.platform === 'win32' && child.pid) {
      spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true });
    } else {
      child.kill();
    }
  } catch {}
}

export function execText(bin: ResolvedBinary | null, args: string[], timeoutMs = 5000): Promise<string> {
  return new Promise((resolve) => {
    if (!bin) {
      resolve('');
      return;
    }
    let child: ChildProcess;
    try {
      child = spawnBinary(bin, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    } catch {
      resolve('');
      return;
    }
    let out = '';
    const timer = setTimeout(() => {
      killProcessTree(child);
      resolve(out);
    }, timeoutMs);
    child.stdout?.on('data', (d: Buffer) => {
      out += d.toString();
    });
    child.on('error', () => {
      clearTimeout(timer);
      resolve('');
    });
    child.on('close', () => {
      clearTimeout(timer);
      resolve(out);
    });
  });
}

// ---------------------------------------------------------------------------
// Process runner with live logging
// ---------------------------------------------------------------------------
export const NOISE_PATTERNS = [
  /rmcp::transport/i,
  /Transport channel closed/i,
  /http\/request failed/i,
  /^\s*Client\(HttpRequest/i,
  /^\s*$/
];

export function runProcess({
  bin,
  args,
  stdinText,
  cwd,
  jobId,
  onLog,
  label,
  timeoutMs = 15 * 60 * 1000,
  onStdout
}: RunProcessOptions): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    const shown = args.map((a) => (a.length > 48 ? `${a.slice(0, 45)}…` : a)).join(' ');
    onLog?.({ jobId, level: 'run', text: `${label || bin.name} ${shown}`, time: Date.now() });
    onLog?.({ jobId, level: 'scope', text: `cwd ${cwd}`, time: Date.now() });

    let child: ChildProcess;
    try {
      child = spawnBinary(bin, args, { cwd, stdio: ['pipe', 'pipe', 'pipe'] });
    } catch (err) {
      reject(err);
      return;
    }

    activeProcesses.set(jobId, child);
    markTiming(jobId, 'spawn');
    const job = jobsList.find((j) => j.id === jobId);
    if (job) job.pid = child.pid || null;

    let stdout = '';
    let stderr = '';
    let finished = false;
    let errLines = 0;
    let errBuffer = '';
    /* Codex echoes the whole prompt on stderr between "user" and "codex";
       that is noise in an activity log. */
    let skipEcho = false;
    const startedAt = Date.now();
    let lastActivityAt = startedAt;
    let lastStallWarnAt = startedAt;

    const logDiagLine = (rawLine: string) => {
      const line = rawLine.replace(/\s+$/, '');
      if (!line.trim()) return;
      if (skipEcho) {
        if (line.trim() === 'codex') skipEcho = false;
        else return;
      } else if (label === 'codex' && line.trim() === 'user') {
        skipEcho = true;
        onLog?.({ jobId, level: 'info', text: 'prompt sent to model', time: Date.now() });
        return;
      }
      if (NOISE_PATTERNS.some((p) => p.test(line)) || errLines >= 40) return;
      errLines++;
      onLog?.({ jobId, level: 'diag', text: clip(line), time: Date.now() });
    };

    const heartbeat = setInterval(() => {
      if (finished) return;
      const now = Date.now();
      const secs = Math.round((now - startedAt) / 1000);
      const silentMs = now - lastActivityAt;
      if (silentMs >= 60_000 && now - lastStallWarnAt >= 60_000) {
        lastStallWarnAt = now;
        onLog?.({
          jobId,
          level: 'warn',
          text: `no output from ${label || bin.name} for ${Math.round(silentMs / 1000)}s — command may be waiting or running a server (use Stop to cancel)`,
          time: now
        });
        return;
      }
      onLog?.({ jobId, level: 'info', text: `waiting for ${label || bin.name} (${secs}s)`, time: now });
    }, 8000);

    const timer = setTimeout(() => {
      if (finished) return;
      finished = true;
      clearInterval(heartbeat);
      activeProcesses.delete(jobId);
      killProcessTree(child);
      reject(new Error(`Timed out after ${Math.round(timeoutMs / 1000)}s`));
    }, timeoutMs);

    child.stdout?.on('data', (chunk: Buffer) => {
      markTiming(jobId, 'firstOutput');
      lastActivityAt = Date.now();
      const text = chunk.toString();
      stdout += text;
      try {
        onStdout?.(text);
      } catch {
        /* a faulty listener must not break the run */
      }
    });

    child.stderr?.on('data', (chunk: Buffer) => {
      lastActivityAt = Date.now();
      const text = chunk.toString();
      stderr += text;
      errBuffer += stripAnsi(text);
      const parts = errBuffer.split(/\r?\n/);
      errBuffer = parts.pop() || '';
      for (const line of parts) logDiagLine(line);
    });

    child.on('error', (err) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      clearInterval(heartbeat);
      activeProcesses.delete(jobId);
      reject(err);
    });

    child.on('close', (code) => {
      markTiming(jobId, 'close');
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      clearInterval(heartbeat);
      activeProcesses.delete(jobId);
      if (errBuffer.trim()) logDiagLine(errBuffer);

      const current = jobsList.find((j) => j.id === jobId);
      if (current && current.status === 'cancelled') {
        reject(new Error('Cancelled by user'));
        return;
      }
      if (stdout.trim()) {
        onLog?.({ jobId, level: 'out', text: `response received (${stdout.trim().length} chars)`, time: Date.now() });
      }
      resolve({ stdout, stderr, code });
    });

    // EPIPE is expected when a CLI exits before reading all of stdin.
    child.stdin?.on('error', () => {});
    if (stdinText) child.stdin?.write(stdinText);
    child.stdin?.end();
  });
}

export function meaningfulStderr(stderr: string): string {
  return stripAnsi(stderr)
    .split(/\r?\n/)
    .filter((l) => l.trim() && !NOISE_PATTERNS.some((p) => p.test(l)))
    .slice(-4)
    .join('\n')
    .trim();
}

export function requireOutput(run: RunResult, name: string): string {
  if (run.code !== 0) {
    const detail = meaningfulStderr(run.stderr) || clip(stripAnsi(run.stdout), 240);
    throw new Error(detail || `${name} exited with code ${run.code}`);
  }
  return run.stdout;
}
