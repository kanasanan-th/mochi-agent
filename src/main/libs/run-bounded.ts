/* Runs one program and keeps only the end of its output: a time limit, a size limit, and a way to stop it with all the
   programs it started. No shell: the arguments are passed as they are. */
import { spawn } from 'child_process';
import { spawnBinary, stripAnsi } from './process';
import type { ResolvedBinary } from '../types/chat.types';

export interface BoundedOptions {
  cwd: string;
  timeoutMs: number;
  /* How many characters from the end of the output are kept. */
  tailChars?: number;
  env?: Record<string, string>;
}

export interface BoundedResult {
  code: number | null;
  tail: string;
  timedOut: boolean;
  cancelled: boolean;
  ms: number;
}

export interface RunHandle {
  result: Promise<BoundedResult>;
  cancel(): void;
}

function killTree(pid: number | undefined, detached: boolean): void {
  if (!pid) return;
  try {
    if (process.platform === 'win32') {
      spawn('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true });
    } else if (detached) {
      process.kill(-pid, 'SIGKILL');
    } else {
      process.kill(pid, 'SIGKILL');
    }
  } catch {}
}

export function runBounded(bin: ResolvedBinary, args: string[], options: BoundedOptions): RunHandle {
  const started = Date.now();
  const tailChars = options.tailChars ?? 4000;
  let tail = '';
  let timedOut = false;
  let cancelled = false;
  let child: ReturnType<typeof spawnBinary> | null = null;
  const detached = process.platform !== 'win32';

  const result = new Promise<BoundedResult>((resolve) => {
    let done = false;
    const finish = (code: number | null): void => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve({ code, tail: stripAnsi(tail).trim(), timedOut, cancelled, ms: Date.now() - started });
    };
    const timer = setTimeout(() => {
      timedOut = true;
      killTree(child?.pid, detached);
    }, options.timeoutMs);
    try {
      child = spawnBinary(options.env ? { ...bin, env: { ...(bin.env ?? {}), ...options.env } } : bin, args, {
        cwd: options.cwd,
        stdio: ['ignore', 'pipe', 'pipe'],
        detached
      });
    } catch (err) {
      tail = err instanceof Error ? err.message : String(err);
      finish(null);
      return;
    }
    const keep = (c: Buffer): void => {
      tail += c.toString();
      if (tail.length > tailChars * 2) tail = tail.slice(-tailChars);
    };
    child.stdout?.on('data', keep);
    child.stderr?.on('data', keep);
    child.on('error', (err) => {
      tail += `\n${err.message}`;
      finish(null);
    });
    child.on('close', (code) => {
      tail = tail.slice(-tailChars);
      finish(code);
    });
  });

  return {
    result,
    cancel: () => {
      cancelled = true;
      killTree(child?.pid, detached);
    }
  };
}
