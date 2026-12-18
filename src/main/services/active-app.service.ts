/*
 * Opt-in Windows Active-App Awareness (Meeting Auto-Quiet).
 * Reads the foreground window title locally on Windows ONLY when explicitly enabled by the user,
 * classifies whether a meeting/call is active, and immediately discards the raw title (never stored or sent).
 */

import { execFile } from 'child_process';

export interface ActiveMeetingResult {
  supported: boolean;
  inMeeting: boolean;
}

const MEETING_PATTERNS: readonly RegExp[] = [
  /\bzoom\s+(?:meeting|workplace|webinar)\b/i,
  /\bgoogle\s+meet\b/i,
  /^meet\s*[-–—]\s*[a-z]{3}-[a-z]{4}-[a-z]{3}/i,
  /\b(?:meeting|call)\b.*\bmicrosoft\s+teams\b/i,
  /\bmicrosoft\s+teams\b.*\b(?:meeting|call)\b/i,
  /\b(?:cisco\s+)?webex\s+(?:meeting|meetings|call)\b/i,
  /\bhuddle\b.*\bslack\b/i,
  /\bslack\b.*\bhuddle\b/i,
  /\bdiscord\b.*\b(?:voice|stage|call)\b/i
];

/* Pure classifier: inspects a window title string and returns only a boolean (never echoes the title). */
export function classifyWindowTitle(title: unknown): boolean {
  if (typeof title !== 'string') return false;
  const clean = title.trim().slice(0, 300);
  if (!clean) return false;
  return MEETING_PATTERNS.some((re) => re.test(clean));
}

/* Minimal Win32 P/Invoke via PowerShell to fetch only the foreground window's title text. */
const PS_FOREGROUND_TITLE =
  'Add-Type -Name Win32Title -Namespace Mochi -MemberDefinition ' +
  '\'[DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow(); ' +
  '[DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, System.Text.StringBuilder text, int count);\'; ' +
  '$h=[Mochi.Win32Title]::GetForegroundWindow(); ' +
  '$sb=New-Object System.Text.StringBuilder 256; ' +
  '[void][Mochi.Win32Title]::GetWindowText($h,$sb,256); ' +
  'Write-Output $sb.ToString()';

export type WindowTitleReader = () => Promise<string>;

export function readWindowsForegroundTitle(): Promise<string> {
  return new Promise((resolve) => {
    if (process.platform !== 'win32') {
      resolve('');
      return;
    }
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', PS_FOREGROUND_TITLE],
      { timeout: 2500, windowsHide: true, maxBuffer: 16 * 1024 },
      (err, stdout) => {
        if (err) {
          resolve('');
          return;
        }
        resolve(String(stdout || '').trim());
      }
    );
  });
}

export async function detectActiveMeeting(
  reader: WindowTitleReader = readWindowsForegroundTitle,
  platform: NodeJS.Platform = process.platform
): Promise<ActiveMeetingResult> {
  if (platform !== 'win32') {
    return { supported: false, inMeeting: false };
  }
  try {
    const title = await reader();
    return { supported: true, inMeeting: classifyWindowTitle(title) };
  } catch {
    return { supported: true, inMeeting: false };
  }
}
