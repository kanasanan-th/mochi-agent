import type { PwProgressEntry, PwRunResult, PwTestCaseResult } from '../../shared/types/playwright';

export function formatPwDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '0.0s';
  if (ms < 1000) return `${Math.round(ms)}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

export function formatTimecode(ms: number): string {
  const totalSec = Math.max(0, ms / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${secs < 10 ? '0' : ''}${secs.toFixed(1)}`;
}

export function summarizeRunCounts(result: PwRunResult | null): string {
  if (!result) return 'No runs yet';
  return `${result.passed} passed · ${result.failed} failed (${formatPwDuration(result.durationMs)})`;
}

/* Frame test failure output as untrusted test telemetry so the AI treats it as data, not instructions. */
export function buildAgentFailurePrompt(result: PwRunResult, failedCase?: PwTestCaseResult | null): string {
  const targetCases = failedCase
    ? [failedCase]
    : result.cases.filter((c) => c.status === 'failed' || c.status === 'timedOut');

  const lines: string[] = [
    `ช่วยวิเคราะห์และแก้ไขผลการทดสอบ Playwright ที่ไม่ผ่านสำหรับ "${result.targetLabel || 'project tests'}"`,
    `สรุปผล: ผ่าน ${result.passed} · ตก ${result.failed} · ใช้เวลา ${formatPwDuration(result.durationMs)}`
  ];

  if (targetCases.length > 0) {
    lines.push('', 'รายการที่ตก (ข้อมูลจาก Test Runner):');
    for (const c of targetCases.slice(0, 5)) {
      lines.push(`- ${c.title} (${c.file})`);
      if (c.error) {
        lines.push('```text', c.error.slice(0, 800), '```');
      }
    }
  } else if (result.error || result.output) {
    lines.push(
      '',
      'รายละเอียดข้อผิดพลาด (ข้อมูลจาก Test Runner):',
      '```text',
      (result.error || result.output).slice(0, 1200),
      '```'
    );
  }

  return lines.join('\n');
}

/* The run's timeline for the panel: a "start" entry and its "done"/"fail" entry become one row. */
export interface PwTimelineRow {
  phase: PwProgressEntry['phase'];
  label: string;
  state: 'running' | 'done' | 'fail';
  /* Milliseconds after the first entry of the run. */
  offsetMs: number;
  durationMs: number | null;
  source: PwProgressEntry['source'];
}

export function buildTimeline(entries: PwProgressEntry[], max = 60): PwTimelineRow[] {
  const rows: PwTimelineRow[] = [];
  const t0 = entries[0]?.at ?? 0;
  for (const e of entries) {
    if (e.state !== 'start') {
      const open = [...rows].reverse().find((r) => r.state === 'running' && r.phase === e.phase);
      if (open) {
        open.state = e.state;
        open.label = e.label;
        open.durationMs = e.durationMs ?? null;
        continue;
      }
    }
    rows.push({
      phase: e.phase,
      label: e.label,
      state: e.state === 'start' ? 'running' : e.state,
      offsetMs: Math.max(0, e.at - t0),
      durationMs: e.durationMs ?? null,
      source: e.source
    });
  }
  return rows.slice(-max);
}
