import path from 'path';
import { ipcMain } from 'electron';
import type { IpcDeps } from './types';
import { detectProviders, detectProvidersFast, getJobsSnapshot, listScopes } from '../services/cli-runner.service';
import * as progression from '../services/progression.service';
import { sanitizeCachedProviders, setLastProviders } from '../libs/provider-cache';
import { emitProvidersToRenderer, isLayoutFlipped } from '../services/window.service';
import { asId, asRecord, asString, isRecord, isUsableDir } from '../validation/ipc-input';
import { parseNotesChange } from '../validation/chat-notes.validation';
import { applyNotesChange, quoteOlder, recentCount } from '../services/chat/notes.service';
import type { ChatNotesView } from '../../shared/types/chat-notes';
import type { NewSessionInput, Session } from '../types/database.types';

/* App start-up state, settings, chat sessions and message history. */
export function registerSessionsIpc({ db }: IpcDeps): void {
  ipcMain.handle('app:get-initial-state', async () => {
    const settings = db.getAllSettings();
    const cached = sanitizeCachedProviders(settings.cached_providers);
    /* Fast startup: check PATH binaries + cached model lists immediately (~100ms), then
       refresh slow CLI model lists (agy/opencode/ollama) in the background without blocking UI. */
    const providers = await detectProvidersFast(cached);
    setLastProviders(providers);
    void detectProviders()
      .then((fresh) => {
        setLastProviders(fresh);
        db.setSetting('cached_providers', fresh);
        emitProvidersToRenderer(fresh);
      })
      .catch(() => {
        /* Background refresh failure is non-fatal; user can still use fast-detected providers or rescan. */
      });

    let provider = asString(settings.provider);
    if (!provider || !providers.some((p) => p.id === provider && p.available)) {
      const firstReal = providers.find((p) => p.available && p.id !== 'demo');
      provider = firstReal ? firstReal.id : 'demo';
    }

    const activeProvider = providers.find((p) => p.id === provider);
    let model = asString(settings.model);
    if (!model || !activeProvider?.models.some((m) => m.id === model)) {
      model = activeProvider?.models?.[0]?.id || 'default';
    }

    const effort = ['low', 'medium', 'high'].includes(asString(settings.effort)) ? settings.effort : 'medium';
    const mode = settings.mode === 'ask' ? 'ask' : 'edit';

    // No implicit project: the user has to choose where the agent may work.
    const projectPath = isUsableDir(settings.project_path) ? path.resolve(settings.project_path) : '';
    const recentProjects = db.getRecentProjects().filter(isUsableDir);
    const scopes = listScopes(projectPath);
    const scopePath = scopes.includes(asString(settings.scope_path)) ? settings.scope_path : '';

    let sessions: Session[] = db.listSessions(40);
    let activeSessionId = asId(settings.active_session_id);
    if (sessions.length === 0) {
      const created = db.createSession({ title: 'New chat', project_path: projectPath, provider, model });
      sessions = [created];
      activeSessionId = created.id;
      db.setSetting('active_session_id', activeSessionId);
    } else if (!activeSessionId || !sessions.some((s) => s.id === activeSessionId)) {
      activeSessionId = sessions[0].id;
      db.setSetting('active_session_id', activeSessionId);
    }

    return {
      providers,
      settings: {
        provider,
        model,
        effort,
        mode,
        sound_enabled: settings.sound_enabled !== false,
        chat_open: Boolean(settings.chat_open),
        settings_open: Boolean(settings.settings_open),
        mcp_on: isRecord(settings.mcp_on) ? settings.mcp_on : {},
        project_path: projectPath,
        scope_path: scopePath,
        use_worktree: settings.use_worktree === true,
        active_session_id: activeSessionId,
        layout_flipped: isLayoutFlipped(),
        companion: isRecord(settings.companion) ? settings.companion : null,
        playbook: isRecord(settings.playbook) ? settings.playbook : null,
        companion_memory: isRecord(settings.companion_memory) ? settings.companion_memory : null
      },
      recentProjects,
      scopes,
      sessions,
      messages: db.getMessages(activeSessionId, 80),
      jobs: getJobsSnapshot(),
      progression: progression.snapshotForUI(settings.progression)
    };
  });

  ipcMain.handle('app:save-settings', (_event, partial: unknown) => {
    if (partial && typeof partial === 'object') {
      for (const [k, v] of Object.entries(partial))
        if (k !== 'steps_projects') db.setSetting(k, v); /* only steps.ipc changes it */
    }
    return true;
  });

  ipcMain.handle('sessions:list', () => db.listSessions(40));

  ipcMain.handle('sessions:create', (_event, opts: unknown = {}) => {
    const session = db.createSession(asRecord(opts) as NewSessionInput);
    db.setSetting('active_session_id', session.id);
    return { session, sessions: db.listSessions(40) };
  });

  ipcMain.handle('sessions:select', (_event, sessionId: unknown) => {
    const id = asId(sessionId);
    db.setSetting('active_session_id', id);
    return { sessionId: id, messages: db.getMessages(id, 80) };
  });

  ipcMain.handle('sessions:delete', (_event, sessionId: unknown) => {
    const id = asId(sessionId);
    if (id !== null) db.deleteSession(id);
    let sessions: Session[] = db.listSessions(40);
    if (sessions.length === 0) {
      const created = db.createSession({ title: 'New chat', project_path: db.getSetting<string>('project_path', '') });
      sessions = [created];
    }
    const activeSessionId = sessions[0].id;
    db.setSetting('active_session_id', activeSessionId);
    return { sessions, activeSessionId, messages: db.getMessages(activeSessionId, 80) };
  });

  const notesView = (sessionId: number): ChatNotesView => ({
    notes: db.getChatNotes(sessionId),
    quotes: quoteOlder(db.olderUserMessages(sessionId, recentCount(db.getSetting<string>('provider', '') ?? '')))
  });

  ipcMain.handle('chat:notes', (_event, sessionId: unknown) => {
    const id = asId(sessionId);
    return id === null ? { notes: null, quotes: [] } : notesView(id);
  });

  ipcMain.handle('chat:notes-change', (_event, payload: unknown) => {
    const change = parseNotesChange(payload);
    if (!change || !db.hasSession(change.sessionId)) throw new Error('Invalid notes change');
    db.setChatNotes(change.sessionId, applyNotesChange(db.getChatNotes(change.sessionId), change));
    return notesView(change.sessionId);
  });

  ipcMain.handle('chat:clear-history', (_event, sessionId: unknown) => {
    db.clearMessages(asId(sessionId));
    return true;
  });
}
