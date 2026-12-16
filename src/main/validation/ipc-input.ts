import fs from 'fs';

/* Guards for IPC arguments: they come from the renderer, so they are untrusted. */

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The value as an object, or an empty one when it is not an object. */
export function asRecord(value: unknown): Record<string, unknown> {
  return isRecord(value) ? value : {};
}

export function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

export function asFiniteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/** A session or message id: a finite number, otherwise null. */
export function asId(value: unknown): number | null {
  return asFiniteNumber(value);
}

/** At most 100 strings; anything else in the list is dropped. */
export function asNames(list: unknown): string[] {
  return Array.isArray(list) ? list.filter((n): n is string => typeof n === 'string').slice(0, 100) : [];
}

export function isUsableDir(p: unknown): p is string {
  try {
    return typeof p === 'string' && p.length > 0 && fs.existsSync(p) && fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
}

export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
