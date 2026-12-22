import { formatChatNotes, mergeReplyNotes, quoteOlder, recentCount } from '../services/chat/notes.service';
import { ipcMain } from 'electron';
import type { IpcDeps } from './types';
import { detectProviders, askAI, cancelJob, getJobsSnapshot, resolveWorkspace } from '../services/cli-runner.service';
import { describeMentions } from '../services/workspace-files.service';
import * as tools from '../services/tools.service';
import * as progression from '../services/progression.service';
import { getLastProviders, setLastProviders } from '../libs/provider-cache';
import { describeFiles } from '../utils/attachments';
import { emitJobsToRenderer, emitLogToRenderer, notifyIfHidden } from '../services/window.service';
import { asId, asNames, asRecord, asString, errorMessage } from '../validation/ipc-input';
import type { MessageChanges } from '../types/database.types';
import { rightsOf, stepsApply, type StepsState } from '../../shared/types/steps';
import { afterRun, sameRoot, startSteps, stepNote, stepsEnabled } from '../services/steps.service';
import type { HistoryMessage, StepCheck } from '../types/chat.types';
import { sanitizeActivity } from '../validation/activity';
import type { Activity } from '../../shared/types/activity';
import { getActiveInstructionsForPrompt } from '../services/plugins.service';
import { sanitizePrefs } from '../../shared/prefs';

/* Changes an agent run attached to its error (so the work done before failing can still be reviewed). */
function changesOfError(err: unknown): MessageChanges | null {
  if (err instanceof Error && 'changes' in err) {
    const changes = (err as Error & { changes?: unknown }).changes;
    return changes ? (changes as MessageChanges) : null;
  }
  return null;
}

/* What the run did before it failed, so the error message can still show its Activity. */
function activityOfError(err: unknown): Activity | null {
  if (err instanceof Error && 'activity' in err)
    return sanitizeActivity((err as Error & { activity?: unknown }).activity);
  return null;
}

/* Providers, background jobs and sending a message to the agent. */
export function registerChatIpc({ db }: IpcDeps): void {
  ipcMain.handle('ai:detect-providers', async () => {
    const providers = await detectProviders();
    setLastProviders(providers);
    db.setSetting('cached_providers', providers);
    return providers;
  });

  ipcMain.handle('jobs:list', () => getJobsSnapshot());
  ipcMain.handle('jobs:cancel', (_event, jobId: unknown) =>
    cancelJob(asId(jobId) ?? Number.NaN, emitLogToRenderer, emitJobsToRenderer)
  );

  ipcMain.handle('ai:send-message', async (_event, payload: unknown) => {
    const input = asRecord(payload);
    const text = input.text;
    const provider = asString(input.provider);
    const model = asString(input.model);
    const effort = asString(input.effort);
    const askedMode = input.mode === 'ask' ? 'ask' : 'edit';
    const attachments = input.attachments;
    const mcpOn = input.mcpOn;
    const mcpAll = input.mcpAll;
    const useWorktree = input.useWorktree === true;
    const projectPath = asString(input.projectPath);
    const scopePath = asString(input.scopePath);
    const sessionId = asId(input.sessionId);

    const cleanText = String(text || '').trim();
    if (!cleanText) return { error: 'Empty message' };

    /* With "follow the steps" on, the step decides what this run may change, whatever mode the page asked for. */
    let step: StepsState | null = null;
    if (
      sessionId &&
      stepsApply(provider, askedMode) &&
      stepsEnabled(db.getSetting('steps_projects', null), projectPath)
    ) {
      const known = db.getSteps(sessionId);
      step = {
        ...(known && sameRoot(known.root, projectPath) ? known : startSteps(cleanText, projectPath)),
        undone: []
      };
      db.setSteps(sessionId, step);
    }
    const mode = step && rightsOf(step.phase) === 'read' ? 'ask' : askedMode;
    /* Read again: the user may have stopped the task or gone back while the agent worked. */
    const recordStep = (result: { ok: boolean; small?: string; check?: StepCheck }): void => {
      const now = step && sessionId ? db.getSteps(sessionId) : null;
      if (step && sessionId && now && now.root === step.root) db.setSteps(sessionId, afterRun(now, step.phase, result));
    };

    const historyBefore = db.getMessages(sessionId, 12);
    const isFirstMessage = historyBefore.length === 0;

    const files = describeFiles(attachments);
    const userMsg = db.addMessage({
      session_id: sessionId,
      role: 'user',
      content: files.length ? `${cleanText}\n\nAttached: ${files.map((f) => f.name).join(', ')}` : cleanText,
      provider,
      model,
      effort
    });

    if (isFirstMessage && sessionId) {
      db.updateSession(sessionId, {
        title: cleanText.length > 30 ? `${cleanText.slice(0, 30)}…` : cleanText,
        project_path: projectPath,
        provider,
        model
      });
    }

    const chatNotes = sessionId
      ? formatChatNotes(
          db.getChatNotes(sessionId),
          quoteOlder(db.olderUserMessages(sessionId, recentCount(provider) + 1))
        )
      : '';
    const providerInfo = getLastProviders().find((p) => p.id === provider) || null;
    const memoryOn = db.getSetting<boolean>('memory_enabled', true) !== false;
    const memories = memoryOn ? db.listMemories(projectPath || null) : [];

    try {
      /* "/name args" becomes the command's or skill's text; the chat keeps
         what the user typed. */
      const expanded = tools.expandSlash(cleanText, projectPath, provider);
      if (expanded.used)
        emitLogToRenderer({
          jobId: 0,
          level: 'info',
          text: `${expanded.used.kind} /${expanded.used.name}`,
          time: Date.now()
        });
      /* "@src/a.ts" names a file or folder of the working folder: tell the agent what each one is (the chat keeps what
         the user typed). */
      const ws = resolveWorkspace(projectPath, scopePath);
      const mentionNote = ws.root ? describeMentions(ws.cwd, cleanText) : '';
      const userPrefs = sanitizePrefs(db.getSetting('prefs', null));
      const customInstructions = getActiveInstructionsForPrompt(db, projectPath || null).map((r) => ({
        title: r.title,
        content: r.content
      }));
      const aiRes = await askAI({
        useWorktree,
        provider,
        model,
        effort,
        projectPath,
        scopePath,
        text: [expanded.text, mentionNote, step ? stepNote(step) : ''].filter(Boolean).join('\n\n'),
        step,
        slashFirst: expanded.native === true,
        personality: userPrefs.personality,
        aceMode: userPrefs.aceMode,
        customInstructions,
        sessionId,
        title: cleanText,
        mcpOn: asNames(mcpOn),
        mcpAll: asNames(mcpAll),
        history: historyBefore as HistoryMessage[],
        chatNotes,
        providerInfo,
        mode,
        attachments: files.map((f) => f.path),
        memories,
        onLog: emitLogToRenderer,
        onJobsChange: emitJobsToRenderer
      });

      recordStep({ ok: true, small: aiRes.small, check: aiRes.stepCheck });
      const assistantMsg = db.addMessage({
        session_id: sessionId,
        role: 'assistant',
        content: aiRes.reply,
        emotion: aiRes.emotion,
        effect: aiRes.effect,
        provider,
        model,
        effort,
        changes: aiRes.changes as MessageChanges | null | undefined,
        activity: aiRes.activity
      });
      /* Read again: the user may have edited the notes, or deleted or cleared the chat, while the agent worked. */
      if (sessionId && userMsg && db.getMessage(userMsg.id)) {
        const notesBefore = db.getChatNotes(sessionId);
        const notesAfter = mergeReplyNotes(notesBefore, aiRes.notes);
        if (notesAfter) db.setChatNotes(sessionId, notesAfter);
      }
      /* Only the user's own words may create memories: not when files or tools
         fed the model outside text, which could smuggle instructions in. */
      let memoryAdded: string[] = [];
      if (memoryOn && !files.length && !expanded.used && !asNames(mcpOn).length) {
        const own: string[] = [];
        const scoped: string[] = [];
        for (const t of aiRes.remember || []) {
          const m = /^project:\s*/i.exec(t);
          if (m && projectPath) scoped.push(t.slice(m[0].length));
          else own.push(t.replace(/^project:\s*/i, ''));
        }
        memoryAdded = [...db.addMemories(own, null), ...db.addMemories(scoped, projectPath)];
      }
      const emptyReply = /No response came back from the CLI/i.test(aiRes.reply || '');
      const progRes = progression.recordTaskResult(db.getSetting('progression', null), {
        mode,
        effort,
        filesChanged: aiRes.changes?.files?.length || 0,
        attachmentsCount: files.length,
        usedTools: Boolean(expanded.used) || asNames(mcpOn).length > 0,
        success: !emptyReply
      });
      db.setSetting('progression', progRes.state);
      notifyIfHidden('Mochi finished', aiRes.reply);
      return {
        userMsg,
        assistantMsg,
        memoryAdded,
        openAction: aiRes.open ?? null,
        browserActions: aiRes.browserActions ?? [],
        sessions: db.listSessions(40),
        progression: progRes.ui,
        rpgEvent: {
          xpGain: progRes.xpGain,
          leveledUp: progRes.leveledUp,
          evolved: progRes.evolved,
          rank: progRes.rank || progRes.ui.rank,
          completedQuests: progRes.completedQuests,
          chestBonus: progRes.chestBonus,
          revenge: progRes.revenge,
          achievements: progRes.achievements || []
        }
      };
    } catch (err) {
      const message = errorMessage(err);
      recordStep({ ok: false, check: (err as { stepCheck?: StepCheck } | null)?.stepCheck });
      const assistantMsg = db.addMessage({
        session_id: sessionId,
        role: 'assistant',
        content: `${provider} failed: ${message}`,
        emotion: 'confused',
        effect: 'question',
        provider,
        model,
        effort,
        changes: changesOfError(err),
        activity: activityOfError(err)
      });
      const progFail = progression.recordTaskResult(db.getSetting('progression', null), {
        mode,
        effort,
        success: false
      });
      db.setSetting('progression', progFail.state);
      notifyIfHidden('Mochi could not finish', message);
      return { userMsg, assistantMsg, sessions: db.listSessions(40), progression: progFail.ui, error: message };
    }
  });
}
