const HTML_ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

export const esc = (s: unknown): string => String(s ?? '').replace(/[&<>"']/g, (c) => HTML_ESCAPES[c] ?? c);

export function folderName(p: string | null | undefined): string {
  if (!p) return '';
  const parts = String(p)
    .replace(/[\\/]+$/, '')
    .split(/[\\/]/);
  return parts[parts.length - 1] || p;
}

export function fmtTime(ts?: number): string {
  return new Date(ts || Date.now()).toLocaleTimeString('en-GB', { hour12: false });
}

export function fmtDate(ts?: number): string {
  if (!ts) return '';
  return new Date(ts).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
}

export const fmtSize = (n: number): string =>
  n < 1024 ? `${n} B` : n < 1048576 ? `${Math.round(n / 1024)} KB` : `${(n / 1048576).toFixed(1)} MB`;

/* The text of a caught error, whatever was thrown. */
export const errorMessage = (err: unknown): string => (err instanceof Error && err.message) || String(err);
