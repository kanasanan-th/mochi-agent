import * as snapshots from '../snapshots.service';
import { rightsOf } from '../../../shared/types/steps';
import type { StepCheck } from '../../types/chat.types';
import { findDocHints } from '../doc-hints.service';
import type { DocHint } from '../../../shared/types/doc-hints';
import { enforceDocsOnly } from '../steps.service';
import { appendNextSteps } from './next-steps.service';
import { clip, errorMessage } from '../../libs/process';
import { ACTIVITY_LIMITS, type Activity, type ActivityLogLine } from '../../../shared/types/activity';
import type { AskParams, ChangeSet, Job, JobLog, RunContext, SlimePayload, ToolActivity } from '../../types/chat.types';
import { expandSlash, listTools } from '../tools.service';
import { getPwMcpBridge } from '../playwright/mcp-bridge.service';
import { buildConversationPrompt, formatAvailableTools } from './prompt.service';
import { formatToolGuide } from '../tool-guide';
import {
  HELPER_GUIDE,
  appendReport,
  canUseHelpers,
  followProposal,
  readOnlyNote,
  skippedReport,
  withoutForgedReport
} from '../helpers';
import { claudeDisallowedTools, enforceProtected, loadPolicy, policyPrompt } from '../policy.service';
import { parseSlimeJson } from './reply-parser.service';
import { redactSecrets } from './stream-parser.service';
import { getJobsSnapshot, jobsList, nextJobId } from './jobs.service';
import { formatTimings, markTiming, takeTimings } from '../../libs/job-timing';
import { resolveWorkspace } from './workspace.service';
import { createJobWorktree, type WorktreeEntry } from '../git-worktree.service';
import fs from 'fs';
import path from 'path';
import { runAgy, runClaude, runCodex, runDemo, runGemini, runOllama, runOpenCode } from './runners.service';

export async function askAI({
  useWorktree = false,
  provider,
  model,
  effort = 'medium',
  projectPath = null,
  scopePath = '',
  text,
  history = [],
  chatNotes = '',
  step = null,
  providerInfo = null,
  mode = 'edit',
  attachments = [],
  memories = [],
  mcpOn = [],
  mcpAll = [],
  sessionId = null,
  title = null,
  slashFirst = false,
  personality = 'calm',
  aceMode = true,
  customInstructions = [],
  onLog,
  onJobsChange
}: AskParams): Promise<SlimePayload> {
  let workspace = resolveWorkspace(projectPath, scopePath);
  const userRoot = workspace.root;
  /* The project's own rules (.mochi/policy.json). A file that cannot be understood stops an Edit job: a rule that is
     half read must not be half applied. Ask mode cannot change files, so it still works. */
  const policyState = loadPolicy(workspace.root);
  if (policyState.status === 'invalid' && mode === 'edit') {
    throw new Error(
      `The project policy (.mochi/policy.json) cannot be used: ${policyState.error}. Fix the file, or switch to Ask mode.`
    );
  }
  const policy = policyState.policy;
  const docsOnly = Boolean(step) && rightsOf(step?.phase ?? 0) === 'docs' && mode === 'edit';
  let stepCheck: StepCheck | undefined;
  const policyText = mode === 'edit' ? policyPrompt(policy) : '';
  /* Only an Edit job in a real project changes files (demo and ollama never do). */
  const editsProject = mode === 'edit' && Boolean(userRoot) && !['demo', 'ollama'].includes(provider);
  const wantsWorktree = editsProject && (useWorktree || policy.requireWorktree);
  /* Two jobs editing the same folder would overwrite each other: the second one is refused, not queued silently. */
  const busyEdit = (): Job | undefined =>
    jobsList.find(
      (j) =>
        j.status === 'running' &&
        j.mode === 'edit' &&
        j.projectPath === userRoot &&
        !j.worktree &&
        !['demo', 'ollama'].includes(j.provider)
    );
  const busyMessage = (j: Job): string =>
    `Another Edit job (#${j.id}) is changing this project. Wait for it to finish, or turn on "separate branch" so jobs do not share one folder.`;
  if (editsProject && !wantsWorktree) {
    const busy = busyEdit();
    if (busy) throw new Error(busyMessage(busy));
  }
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
    lastLog: 'Starting',
    skills: [],
    mcps: []
  };
  jobsList.unshift(job);
  if (jobsList.length > 25) jobsList.length = 25;
  markTiming(jobId, 'start');

  /* The job log is kept with the reply, so the chat can show it on demand. */
  const logLines: ActivityLogLine[] = [];
  let toolActivity: ToolActivity | null = null;
  const buildActivity = (): Activity => ({
    items: toolActivity?.items ?? [],
    truncated: toolActivity?.truncated ?? 0,
    log: logLines.slice(-ACTIVITY_LIMITS.log),
    ms: toolActivity?.ms ?? (job.endedAt ? job.endedAt - job.startedAt : Date.now() - job.startedAt),
    usage: toolActivity?.usage ?? null
  });

  const emit = (entry: JobLog) => {
    logLines.push({
      level: entry.level,
      text: redactSecrets(clip(entry.text, ACTIVITY_LIMITS.logText)),
      time: entry.time
    });
    if (logLines.length > ACTIVITY_LIMITS.log * 2) logLines.splice(0, logLines.length - ACTIVITY_LIMITS.log);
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

  /* The job's own branch and folder. When the project policy requires it and it cannot be made, the job stops. */
  let worktree: WorktreeEntry | null = null;
  if (wantsWorktree && userRoot) {
    const made = await createJobWorktree(userRoot, jobId, title || text);
    if (made.ok) {
      worktree = made.entry;
      const scoped = workspace.scope ? path.join(made.entry.path, workspace.scope) : made.entry.path;
      const scopeThere = fs.existsSync(scoped);
      workspace = {
        root: made.entry.path,
        cwd: scopeThere ? scoped : made.entry.path,
        scope: scopeThere ? workspace.scope : ''
      };
      job.worktree = made.entry.branch;
      emit({ jobId, level: 'info', text: `working in branch ${made.entry.branch}`, time: Date.now() });
      if (made.dirty) {
        emit({
          jobId,
          level: 'warn',
          text: `${made.dirty} uncommitted change(s) in your folder are not in this branch (it starts from the last commit)`,
          time: Date.now()
        });
      }
    } else if (policy.requireWorktree) {
      job.status = 'error';
      job.endedAt = Date.now();
      takeTimings(jobId);
      emit({
        jobId,
        level: 'err',
        text: clip(`separate branch required by policy: ${made.error}`, 200),
        time: Date.now()
      });
      throw new Error(
        `The project policy requires a separate branch for Edit jobs, but it could not be made: ${made.error}`
      );
    } else {
      emit({
        jobId,
        level: 'warn',
        text: `separate branch not used (${made.error}); the job works in your folder`,
        time: Date.now()
      });
      const busy = busyEdit();
      if (busy) {
        job.status = 'error';
        job.endedAt = Date.now();
        takeTimings(jobId);
        throw new Error(busyMessage(busy));
      }
    }
  }

  /* Edit mode: snapshot the scope before the agent runs, so the files it
     changes can be listed, diffed and reverted afterwards. */
  let before: string | null = null;
  /* In a documents step the whole project is watched, not only the scope. */
  const watched = docsOnly ? '' : workspace.scope;
  const canEdit = mode === 'edit' && workspace.root && !['demo', 'ollama'].includes(provider);
  if (canEdit && workspace.root) {
    if (await snapshots.isAvailable()) {
      try {
        emit({ jobId, level: 'info', text: 'snapshot of files before the job', time: Date.now() });
        before = await snapshots.snapshot(workspace.root, watched);
      } catch (err) {
        emit({ jobId, level: 'warn', text: `snapshot skipped: ${clip(errorMessage(err), 120)}`, time: Date.now() });
      }
    } else {
      emit({ jobId, level: 'warn', text: 'git not found: changed files will not be tracked', time: Date.now() });
    }
  }
  markTiming(jobId, 'snapshotBefore');
  /* Without a snapshot nothing could be put back, so a step with limited rights does not start. */
  if (docsOnly && !before) {
    job.status = 'error';
    job.endedAt = Date.now();
    takeTimings(jobId);
    throw new Error('ขั้นนี้แก้ได้เฉพาะเอกสาร แต่ Mochi บันทึกสภาพไฟล์ก่อนเริ่มไม่ได้ จึงยังไม่เริ่มงาน (ต้องมี git ในเครื่อง)');
  }
  const collectChanges = async (): Promise<ChangeSet | null> => {
    const root = workspace.root;
    if (!before || !root) return null;
    try {
      const after = await snapshots.snapshot(root, watched);
      const files = await snapshots.changedFiles(root, before, after);
      emit({ jobId, level: 'info', text: `${files.length} file(s) changed`, time: Date.now() });
      if (!files.length) return null;
      /* Files the project protects are put back, whatever the agent did: this does not depend on the CLI. */
      await enforceProtected(
        policy,
        files,
        (file) => snapshots.revertFile(root, before, after, file),
        (text) => emit({ jobId, level: 'warn', text, time: Date.now() })
      );
      if (docsOnly)
        stepCheck = await enforceDocsOnly(
          files,
          (file) => snapshots.revertFile(root, before, after, file),
          (text) => emit({ jobId, level: 'warn', text, time: Date.now() })
        );
      let docHints: DocHint[] = [];
      try {
        docHints = findDocHints(root, files);
      } catch (err) {
        emit({
          jobId,
          level: 'warn',
          text: `documents not checked: ${clip(errorMessage(err), 100)}`,
          time: Date.now()
        });
      }
      return {
        ...(docHints.length ? { docHints } : {}),
        ...(worktree ? { worktree: { branch: worktree.branch, path: worktree.path } } : {}),
        root,
        scope: watched,
        before,
        after,
        files: files.slice(0, 300),
        total: files.length
      };
    } catch (err) {
      /* Unknown is not the same as allowed: the user has to look before the next step. */
      if (docsOnly) stepCheck = { undone: [], failed: ['(ตรวจรายการไฟล์ที่เปลี่ยนไม่ได้)'] };
      emit({
        jobId,
        level: 'warn',
        text: `could not list changed files: ${clip(errorMessage(err), 120)}`,
        time: Date.now()
      });
      return null;
    }
  };

  /* agy refuses shell and MCP in Ask mode (agyLimits), so they are not offered to it. */
  const agyAsk = provider === 'agy' && mode === 'ask';
  /* Listing reads a few folders; a failure must not stop the chat. */
  let availableTools = '';
  try {
    availableTools = formatAvailableTools(listTools(provider, userRoot), agyAsk ? [] : mcpOn);
  } catch {}
  const guideOn = new Set<string>(agyAsk ? [] : mcpOn || []);
  if (provider === 'claude' && workspace.root && getPwMcpBridge()) guideOn.add('mochi-playwright');
  /* Helpers read the user's own folder, so a job in a separate branch (another copy of the files) does not get them. */
  const helperRoot = !slashFirst && !worktree && canUseHelpers(provider, workspace.root) ? workspace.root : null;
  const toolsWithoutHelpers = [
    availableTools,
    formatToolGuide(guideOn, mode),
    policyText,
    agyAsk ? readOnlyNote(workspace.root, workspace.scope) : ''
  ]
    .filter(Boolean)
    .join('\n\n');
  availableTools = [toolsWithoutHelpers, helperRoot ? HELPER_GUIDE : ''].filter(Boolean).join('\n\n');

  const prompt = buildConversationPrompt(
    text,
    history,
    effort,
    workspace,
    mode,
    attachments,
    memories,
    slashFirst,
    personality,
    aceMode,
    customInstructions,
    availableTools,
    chatNotes
  );
  markTiming(jobId, 'promptReady');
  /* The name after the leading slash, so the adapter can check that the CLI really expanded it. */
  const expectSlash = slashFirst ? (/^\/([\w.:-]+)/.exec(text)?.[1] ?? null) : null;
  const ctx: RunContext = {
    prompt,
    text,
    history,
    chatNotes,
    memories,
    attachments,
    model,
    effort,
    workspace,
    mode,
    mcpOn,
    mcpAll,
    blockedTools: mode === 'edit' ? claudeDisallowedTools(policy) : [],
    cwd: workspace.cwd,
    providerInfo,
    jobId,
    onLog: emit,
    expectSlash,
    recordActivity: (outcome) => {
      toolActivity = outcome;
    },
    recordJobItem: (item) => {
      const list = (job.tools ??= []);
      const copy = { ...item };
      const at = list.findIndex((t) => t.id === item.id);
      if (at >= 0) list[at] = copy;
      else if (list.length < 40) list.push(copy);
      onJobsChange?.(getJobsSnapshot());
    },
    recordJobTool: (kind, name) => {
      const clean = redactSecrets(clip(name, 60));
      if (!clean) return;
      const list = kind === 'skill' ? (job.skills ??= []) : (job.mcps ??= []);
      if (!list.includes(clean) && list.length < 16) {
        list.push(clean);
        onJobsChange?.(getJobsSnapshot());
      }
    }
  };

  const runProvider = async (c: RunContext): Promise<string> => {
    switch (provider) {
      case 'demo':
        return runDemo({ userText: c.text, effort, workspace, jobId, onLog: emit });
      case 'claude':
        return runClaude(c);
      case 'codex':
        return runCodex(c);
      case 'agy':
        return runAgy(c);
      case 'opencode':
        return runOpenCode(c);
      case 'gemini':
        return runGemini(c);
      case 'ollama':
        return runOllama(c);
      default:
        throw new Error(`Unknown provider: ${provider}`);
    }
  };

  try {
    let parsed = parseSlimeJson(await runProvider(ctx));

    /* The model asked for a skill: load it the same way "/name" does and run the task once more. Only one extra
       turn, only a listed skill the model may call itself, and never when the user already started with a slash. */
    if (parsed.useSkill && !slashFirst) {
      const wanted = parsed.useSkill;
      const listed = listTools(provider, userRoot).skills.find((s) => s.name === wanted);
      const expanded = listed && !listed.userOnly ? expandSlash(`/${wanted} ${text}`, userRoot, provider) : null;
      if (expanded?.used?.kind === 'skill') {
        emit({ jobId, level: 'info', text: `skill /${wanted} (requested by the agent)`, time: Date.now() });
        const native = expanded.native === true;
        const second = await runProvider({
          ...ctx,
          text: expanded.text,
          expectSlash: native ? wanted : null,
          prompt: buildConversationPrompt(
            expanded.text,
            history,
            effort,
            workspace,
            mode,
            attachments,
            memories,
            native,
            personality,
            aceMode,
            customInstructions,
            policyText,
            chatNotes
          )
        });
        parsed = parseSlimeJson(second);
      } else {
        emit({
          jobId,
          level: 'warn',
          text: `agent asked for an unavailable skill: ${clip(wanted, 40)}`,
          time: Date.now()
        });
      }
      delete parsed.useSkill;
    }
    parsed.reply = withoutForgedReport(parsed.reply);
    let helperChanges: ChangeSet | null = null;
    if (parsed.helpers?.kind === 'skip') {
      if (helperRoot) parsed.reply = appendReport(parsed.reply, skippedReport(parsed.helpers.reason));
    } else if (parsed.helpers && helperRoot) {
      parsed = await followProposal({
        proposal: parsed.helpers,
        lead: job,
        ctx,
        root: helperRoot,
        request: text,
        again: async (addition) => {
          const nextText = `${text}${addition}`;
          const payload = parseSlimeJson(
            await runProvider({
              ...ctx,
              text: nextText,
              prompt: buildConversationPrompt(
                nextText,
                history,
                effort,
                workspace,
                mode,
                attachments,
                memories,
                false,
                personality,
                aceMode,
                customInstructions,
                toolsWithoutHelpers,
                chatNotes
              )
            })
          );
          return { ...payload, reply: withoutForgedReport(payload.reply) };
        },
        onLog: emit,
        onJobsChange
      });
      helperChanges = parsed.changes ?? null;
    }
    delete parsed.helpers;
    parsed.reply = appendNextSteps(
      parsed.reply,
      parsed.next /* the step bar has the way on */,
      Boolean(parsed.browserActions?.length) || (step !== null && step.phase !== 5)
    );
    delete parsed.next;
    markTiming(jobId, 'cliDone');
    parsed.changes = (await collectChanges()) ?? helperChanges;
    if (stepCheck) parsed.stepCheck = stepCheck;
    markTiming(jobId, 'changes');
    job.filesChanged = parsed.changes?.total || 0;
    job.status = 'done';
    job.endedAt = Date.now();
    markTiming(jobId, 'end', job.endedAt);
    const timing = formatTimings(takeTimings(jobId));
    if (timing) emit({ jobId, level: 'info', text: timing, time: Date.now() });
    emit({
      jobId,
      level: 'ok',
      text: `Done in ${((job.endedAt - job.startedAt) / 1000).toFixed(1)}s (${parsed.emotion}/${parsed.effect})`,
      time: Date.now()
    });
    parsed.activity = buildActivity();
    return parsed;
  } catch (err) {
    markTiming(jobId, 'end');
    const failedTiming = formatTimings(takeTimings(jobId));
    if (failedTiming) emit({ jobId, level: 'info', text: failedTiming, time: Date.now() });
    if (job.status !== 'cancelled') {
      job.status = 'error';
      job.endedAt = Date.now();
      emit({ jobId, level: 'err', text: clip(errorMessage(err), 200), time: Date.now() });
    }
    // A failed or stopped job may still have changed files.
    const failure = err as Error & { changes?: ChangeSet | null; activity?: Activity | null; stepCheck?: StepCheck };
    failure.changes = await collectChanges();
    failure.stepCheck = stepCheck;
    failure.activity = buildActivity();
    job.filesChanged = failure.changes?.total || 0;
    throw err;
  }
}
