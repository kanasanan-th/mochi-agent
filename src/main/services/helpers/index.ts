/* Connects the helper flow to the job list, agy and the snapshots, and gives the main agent its second turn. */
import fs from 'fs';
import type { ActivityUsage } from '../../../shared/types/activity';
import type { HelperRunView } from '../../../shared/types/helpers';
import type { ChangeSet, Job, JobsChangeHandler, LogHandler, RunContext, SlimePayload } from '../../types/chat.types';
import type { HelperProposal } from '../../validation/helpers.validation';
import { clip, errorMessage } from '../../libs/process';
import * as snapshots from '../snapshots.service';
import { cancelJob, getJobsSnapshot, jobsList, nextJobId } from '../chat/jobs.service';
import { runAgy } from '../chat/runners.service';
import { appendReport, buildReport, resultsForLead, skippedReport, withoutHelpers } from './brief.service';
import { runHelpers } from './coordinator.service';

export { HELPER_GUIDE, appendReport, readOnlyNote, skippedReport, withoutForgedReport } from './brief.service';
export { answerHelperRun } from './coordinator.service';

/* Only a CLI whose read-only run was proven to refuse edits may run helpers. */
export const canUseHelpers = (provider: string, root: string | null): root is string =>
  provider === 'agy' && Boolean(root);

let publisher: (view: HelperRunView) => void = () => {};
export const setHelperPublisher = (fn: (view: HelperRunView) => void): void => {
  publisher = fn;
};

const totalTokens = (u: ActivityUsage | null | undefined): number => (u ? u.contextTokens + u.outputTokens : 0);

interface FollowUpInput {
  proposal: HelperProposal;
  lead: Job;
  ctx: RunContext;
  root: string;
  request: string;
  /* Runs the main agent once more with this text added to the user's message. */
  again(addition: string): Promise<SlimePayload>;
  onLog: LogHandler;
  onJobsChange?: JobsChangeHandler;
}

export async function followProposal(input: FollowUpInput): Promise<SlimePayload> {
  const { proposal, lead, ctx, root, onLog, onJobsChange, again } = input;
  const alone = async (why: string): Promise<SlimePayload> => {
    if (lead.status === 'cancelled') throw new Error('Cancelled by user');
    onLog({ jobId: lead.id, level: 'info', text: clip(`no helpers: ${why}`, 160), time: Date.now() });
    const payload = await again(withoutHelpers(why));
    return { ...payload, reply: appendReport(payload.reply, skippedReport(why)) };
  };
  if (proposal.kind === 'skip') throw new Error('nothing to run');
  if (proposal.kind === 'incomplete') return alone(`ใบสั่งงานไม่ครบ: ${proposal.problems.slice(0, 3).join(', ')}`);

  const jobIds = new Map<number, number>();
  const { workspace } = ctx;
  let before: string | null = null;
  const changeSet = async (): Promise<ChangeSet | null> => {
    if (!before) return null;
    const after = await snapshots.snapshot(root, workspace.scope);
    const files = await snapshots.changedFiles(root, before, after);
    return files.length
      ? { root, scope: workspace.scope, before, after, files: files.slice(0, 300), total: files.length }
      : null;
  };
  let changes: ChangeSet | null = null;

  const outcome = await runHelpers(
    {
      sessionId: lead.sessionId,
      root,
      cwd: fs.realpathSync.native(workspace.cwd),
      request: input.request,
      reason: proposal.reason,
      briefs: proposal.briefs,
      provider: lead.provider,
      model: lead.model
    },
    {
      publish: (view) => publisher(view),
      isCancelled: () => lead.status === 'cancelled',
      cancelOne: (i) => {
        const id = jobIds.get(i);
        if (id !== undefined) cancelJob(id, onLog, onJobsChange);
      },
      trackChanges: async () => {
        try {
          if (await snapshots.isAvailable()) before = await snapshots.snapshot(root, workspace.scope);
        } catch (err) {
          onLog({
            jobId: lead.id,
            level: 'warn',
            text: clip(`file changes are not watched: ${errorMessage(err)}`, 160),
            time: Date.now()
          });
        }
        return async () => {
          try {
            changes = await changeSet();
          } catch {}
          return changes?.files.map((f) => f.path) ?? [];
        };
      },
      runOne: async (i, brief, prompt, timeoutMs, onStep) => {
        const id = nextJobId();
        jobIds.set(i, id);
        const job: Job = {
          id,
          title: clip(brief.title, 40),
          provider: lead.provider,
          model: lead.model,
          effort: lead.effort,
          projectPath: lead.projectPath,
          scope: lead.scope,
          mode: 'ask',
          sessionId: lead.sessionId,
          filesChanged: 0,
          status: 'running',
          startedAt: Date.now(),
          endedAt: null,
          pid: null,
          lastLog: 'Starting',
          skills: [],
          mcps: []
        };
        /* After the main job, so "Stop" in the chat still finds the main job first. */
        jobsList.splice(jobsList.indexOf(lead) + 1, 0, job);
        if (jobsList.length > 25) jobsList.length = 25;
        const emit: LogHandler = (entry) => {
          job.lastLog = entry.text;
          onLog(entry);
          onJobsChange?.(getJobsSnapshot());
        };
        let nested = false;
        let tokens = 0;
        try {
          const text = await runAgy({
            ...ctx,
            prompt,
            text: prompt,
            history: [],
            memories: [],
            attachments: [],
            mode: 'ask',
            readOnly: true,
            timeoutMs,
            mcpOn: [],
            blockedTools: [],
            jobId: id,
            onLog: emit,
            expectSlash: null,
            recordJobTool: undefined,
            recordActivity: (a) => {
              tokens = totalTokens(a.usage);
            },
            recordJobItem: (item, phase) => {
              const tools = (job.tools ??= []);
              const at = tools.findIndex((t) => t.id === item.id);
              if (at >= 0) tools[at] = { ...item };
              else if (tools.length < 40) tools.push({ ...item });
              if (item.kind === 'agent' && !nested) {
                nested = true;
                cancelJob(id, emit, onJobsChange);
              } else if (phase === 'start') onStep(clip(item.detail || item.name, 120));
            }
          });
          if (nested) throw new Error('nested');
          job.status = 'done';
          return { text, tokens };
        } catch (err) {
          if (job.status !== 'cancelled') job.status = 'error';
          if (nested) throw new Error('ผู้ช่วยเปิด sub agent ของตัวเอง ซึ่งไม่ได้รับอนุญาต Mochi จึงหยุดไว้', { cause: err });
          throw err;
        } finally {
          job.endedAt = Date.now();
          onJobsChange?.(getJobsSnapshot());
        }
      }
    }
  );

  if (lead.status === 'cancelled') throw new Error('Cancelled by user');
  if (outcome.kind === 'none') {
    const payload = await alone(outcome.why);
    return outcome.changed.length ? { ...payload, changes } : payload;
  }
  const passed = outcome.helpers.filter((h) => h.status === 'passed').length;
  onLog({
    jobId: lead.id,
    level: 'info',
    text: `helpers: ${passed}/${outcome.helpers.length} accepted, ${outcome.helpers.reduce((n, h) => n + h.tokens, 0)} tokens`,
    time: Date.now()
  });
  let payload: SlimePayload;
  try {
    payload = await again(resultsForLead(outcome.helpers));
  } catch (err) {
    /* Checked results are worth keeping even when the main agent could not combine them. */
    if ((lead.status as string) === 'cancelled' || !passed) throw err;
    onLog({
      jobId: lead.id,
      level: 'warn',
      text: clip(`combining failed: ${errorMessage(err)}`, 160),
      time: Date.now()
    });
    const reply = `รวมผลไม่สำเร็จ: ${clip(errorMessage(err), 200)}\n\nผลที่ผู้ช่วยส่งมาอยู่ด้านล่าง ยังไม่ได้สรุปรวมกัน`;
    return {
      emotion: 'neutral',
      effect: '',
      reply: appendReport(reply, buildReport(outcome.helpers, outcome.ms, ['สรุปผลจากผู้ช่วยให้หน่อย']))
    };
  }
  return {
    ...payload,
    remember: [] /* file contents reached the model: nothing it says now becomes a memory */,
    reply: appendReport(payload.reply, buildReport(outcome.helpers, outcome.ms, payload.next ?? []))
  };
}
