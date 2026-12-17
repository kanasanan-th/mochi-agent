import * as snapshots from '../snapshots.service';
import { clip, errorMessage } from '../../libs/process';
import type { AskParams, ChangeSet, Job, JobLog, RunContext, SlimePayload } from '../../types/chat.types';
import { buildConversationPrompt } from './prompt.service';
import { parseSlimeJson } from './reply-parser.service';
import { getJobsSnapshot, jobsList, nextJobId } from './jobs.service';
import { resolveWorkspace } from './workspace.service';
import { runAgy, runClaude, runCodex, runDemo, runGemini, runOllama, runOpenCode } from './runners.service';

export async function askAI({
  provider,
  model,
  effort = 'medium',
  projectPath = null,
  scopePath = '',
  text,
  history = [],
  providerInfo = null,
  mode = 'edit',
  attachments = [],
  memories = [],
  mcpOn = [],
  mcpAll = [],
  sessionId = null,
  title = null,
  onLog,
  onJobsChange
}: AskParams): Promise<SlimePayload> {
  const workspace = resolveWorkspace(projectPath, scopePath);
  const jobId = nextJobId();
  const job: Job = {
    id: jobId,
    title: clip(title || text, 40),
    provider,
    model: model || 'default',
    effort,
    projectPath: workspace.root,
    scope: workspace.scope,
    mode,
    sessionId,
    filesChanged: 0,
    status: 'running',
    startedAt: Date.now(),
    endedAt: null,
    pid: null,
    lastLog: 'Starting'
  };
  jobsList.unshift(job);
  if (jobsList.length > 25) jobsList.length = 25;

  const emit = (entry: JobLog) => {
    job.lastLog = entry.text;
    onLog?.(entry);
    onJobsChange?.(getJobsSnapshot());
  };

  onJobsChange?.(getJobsSnapshot());
  emit({
    jobId,
    level: 'start',
    text: `Job #${jobId} ${provider}/${model || 'default'} effort=${effort} mode=${mode}`,
    time: Date.now()
  });

  /* Edit mode: snapshot the scope before the agent runs, so the files it
     changes can be listed, diffed and reverted afterwards. */
  let before: string | null = null;
  const canEdit = mode === 'edit' && workspace.root && !['demo', 'ollama'].includes(provider);
  if (canEdit && workspace.root) {
    if (await snapshots.isAvailable()) {
      try {
        emit({ jobId, level: 'info', text: 'snapshot of files before the job', time: Date.now() });
        before = await snapshots.snapshot(workspace.root, workspace.scope);
      } catch (err) {
        emit({ jobId, level: 'warn', text: `snapshot skipped: ${clip(errorMessage(err), 120)}`, time: Date.now() });
      }
    } else {
      emit({ jobId, level: 'warn', text: 'git not found: changed files will not be tracked', time: Date.now() });
    }
  }
  const collectChanges = async (): Promise<ChangeSet | null> => {
    const root = workspace.root;
    if (!before || !root) return null;
    try {
      const after = await snapshots.snapshot(root, workspace.scope);
      const files = await snapshots.changedFiles(root, before, after);
      emit({ jobId, level: 'info', text: `${files.length} file(s) changed`, time: Date.now() });
      if (!files.length) return null;
      return {
        root,
        scope: workspace.scope,
        before,
        after,
        files: files.slice(0, 300),
        total: files.length
      };
    } catch (err) {
      emit({
        jobId,
        level: 'warn',
        text: `could not list changed files: ${clip(errorMessage(err), 120)}`,
        time: Date.now()
      });
      return null;
    }
  };

  const prompt = buildConversationPrompt(text, history, effort, workspace, mode, attachments, memories);
  const ctx: RunContext = {
    prompt,
    text,
    history,
    memories,
    attachments,
    model,
    effort,
    workspace,
    mode,
    mcpOn,
    mcpAll,
    cwd: workspace.cwd,
    providerInfo,
    jobId,
    onLog: emit
  };

  try {
    let raw: string;
    switch (provider) {
      case 'demo':
        raw = await runDemo({ userText: text, effort, workspace, jobId, onLog: emit });
        break;
      case 'claude':
        raw = await runClaude(ctx);
        break;
      case 'codex':
        raw = await runCodex(ctx);
        break;
      case 'agy':
        raw = await runAgy(ctx);
        break;
      case 'opencode':
        raw = await runOpenCode(ctx);
        break;
      case 'gemini':
        raw = await runGemini(ctx);
        break;
      case 'ollama':
        raw = await runOllama(ctx);
        break;
      default:
        throw new Error(`Unknown provider: ${provider}`);
    }

    const parsed = parseSlimeJson(raw);
    parsed.changes = await collectChanges();
    job.filesChanged = parsed.changes?.total || 0;
    job.status = 'done';
    job.endedAt = Date.now();
    emit({
      jobId,
      level: 'ok',
      text: `Done in ${((job.endedAt - job.startedAt) / 1000).toFixed(1)}s (${parsed.emotion}/${parsed.effect})`,
      time: Date.now()
    });
    return parsed;
  } catch (err) {
    if (job.status !== 'cancelled') {
      job.status = 'error';
      job.endedAt = Date.now();
      emit({ jobId, level: 'err', text: clip(errorMessage(err), 200), time: Date.now() });
    }
    // A failed or stopped job may still have changed files.
    const failure = err as Error & { changes?: ChangeSet | null };
    failure.changes = await collectChanges();
    job.filesChanged = failure.changes?.total || 0;
    throw err;
  }
}
