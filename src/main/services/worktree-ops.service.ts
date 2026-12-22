/* One long operation (an install or the checks) at a time per job folder, and a way to stop it. */
import type { RunHandle } from '../libs/run-bounded';
import { pathKey } from './git-worktree.service';

const active = new Map<string, { handle: RunHandle | null; cancelled: boolean }>();

export function beginOp(dir: string): boolean {
  const key = pathKey(dir);
  if (active.has(key)) return false;
  active.set(key, { handle: null, cancelled: false });
  return true;
}

export function attach(dir: string, handle: RunHandle): void {
  const op = active.get(pathKey(dir));
  if (!op) return;
  op.handle = handle;
  if (op.cancelled) handle.cancel();
}

export function endOp(dir: string): void {
  active.delete(pathKey(dir));
}

export function cancelOp(dir: string): boolean {
  const op = active.get(pathKey(dir));
  if (!op) return false;
  op.cancelled = true;
  op.handle?.cancel();
  return true;
}

export const isBusy = (dir: string): boolean => active.has(pathKey(dir));
