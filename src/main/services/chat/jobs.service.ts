import { spawn } from 'child_process';
import type { ChildProcess } from 'child_process';
import type { Job, JobSnapshot, JobsChangeHandler, LogHandler } from '../../types/chat.types';

// Registry of jobs (running + recent) shown in the Jobs tab.
let nextJobSeq = 1;
export const jobsList: Job[] = [];
export const activeProcesses = new Map<number, ChildProcess>();

const SNAPSHOT_JOBS_WITH_TOOLS = 6;
const SNAPSHOT_TOOLS = 30;

export function nextJobId(): number {
  return nextJobSeq++;
}

export function getJobsSnapshot(): JobSnapshot[] {
  return jobsList.slice(0, 15).map((j, idx) => ({
    id: j.id,
    title: j.title,
    provider: j.provider,
    model: j.model,
    effort: j.effort,
    projectPath: j.projectPath,
    scope: j.scope,
    mode: j.mode,
    sessionId: j.sessionId,
    filesChanged: j.filesChanged,
    status: j.status,
    startedAt: j.startedAt,
    endedAt: j.endedAt,
    pid: j.pid,
    lastLog: j.lastLog,
    skills: j.skills ? [...j.skills] : [],
    mcps: j.mcps ? [...j.mcps] : [],
    /* Sent with every log line, so only the newest jobs carry their tool list and each output is cut short. */
    tools:
      idx < SNAPSHOT_JOBS_WITH_TOOLS && j.tools
        ? j.tools.slice(-SNAPSHOT_TOOLS).map((t) => ({ ...t, ...(t.output ? { output: t.output.slice(0, 200) } : {}) }))
        : []
  }));
}

export function cancelJob(jobId: number, onLog?: LogHandler, onJobsChange?: JobsChangeHandler): boolean {
  const proc = activeProcesses.get(jobId);
  const job = jobsList.find((j) => j.id === jobId);
  if (proc) {
    try {
      if (process.platform === 'win32' && proc.pid) {
        spawn('taskkill', ['/PID', String(proc.pid), '/T', '/F'], { windowsHide: true });
      } else {
        proc.kill('SIGTERM');
      }
    } catch {}
    activeProcesses.delete(jobId);
  }
  if (job && job.status === 'running') {
    job.status = 'cancelled';
    job.endedAt = Date.now();
    job.lastLog = 'Cancelled by user';
    onLog?.({ jobId, level: 'warn', text: `Job #${jobId} cancelled`, time: Date.now() });
    onJobsChange?.(getJobsSnapshot());
    return true;
  }
  return false;
}
