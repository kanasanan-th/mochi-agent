import { iconSvg } from '../libs/icons';
import { soundEngine } from '../libs/sound';
import { state } from '../store/state';
import { els } from '../store/elements';
import { esc, fmtDate } from '../utils/format';
import { api } from '../libs/api';
import { buildSessionGroups, toggleGroupFlag } from '../logic/sessions-tree';
import { renderMessages } from './chat';
import { switchTab } from './shell';
import { applyProject, renderModelDropdown, renderProviderDropdown } from '../context/project';
import { showNotice } from '../components/notice';
import { syncNavDrawer } from '../components/nav-drawer';
import { refreshTools } from './tools';
import type { Timer } from '../types/ui';

export function renderSessions() {
  syncNavDrawer();
  els.sessionsList.innerHTML = '';
  if (!state.sessions.length) {
    els.sessionsList.innerHTML = '<div class="empty-state">No saved chats yet.</div>';
    return;
  }

  const runningIds = new Set<number>();
  for (const j of state.jobs) {
    if (j.status === 'running' && typeof j.sessionId === 'number') runningIds.add(j.sessionId);
  }

  const groups = buildSessionGroups({
    sessions: state.sessions,
    query: state.chatQuery,
    activeSessionId: state.settings.active_session_id,
    currentProjectPath: state.settings.project_path,
    runningSessionIds: runningIds,
    expandedOverrides: state.sessionGroupsExpanded,
    showAllOverrides: state.sessionGroupsShowAll
  });
  if (!groups.length) {
    els.sessionsList.innerHTML = '<div class="empty-state">No chats match your search.</div>';
    return;
  }

  for (const group of groups) {
    const head = document.createElement('button');
    head.type = 'button';
    head.className = 'group-head';
    head.setAttribute('aria-expanded', String(group.expanded));
    head.title = group.projectPath || 'No project';
    head.innerHTML = `
      <span class="group-chevron">${iconSvg('arrow', 12)}</span>
      ${group.projectPath ? iconSvg('folder', 14) : ''}
      <span class="group-name">${esc(group.label)}</span>
      ${!group.expanded && group.hasRunning ? '<span class="group-run-dot" title="Running chat inside"></span>' : ''}
      <span class="group-count">${group.totalCount}</span>
    `;
    head.addEventListener('click', () => {
      soundEngine.playClick();
      state.sessionGroupsExpanded = toggleGroupFlag(state.sessionGroupsExpanded, group.key, group.expanded);
      renderSessions();
    });
    els.sessionsList.appendChild(head);

    for (const s of group.visibleSessions) {
      const card = document.createElement('div');
      card.className = `session-card${s.id === state.settings.active_session_id ? ' active' : ''}`;
      const isRunning = runningIds.has(s.id);
      const bits = [`${s.message_count || 0} message${s.message_count === 1 ? '' : 's'}`];
      if (s.files_changed) bits.push(`${s.files_changed} file${s.files_changed === 1 ? '' : 's'} changed`);
      bits.push(fmtDate(s.updated_at));
      card.innerHTML = `
        <div class="session-info">
          <div class="session-title">${esc(s.title || 'Chat')}</div>
          <div class="session-meta">${esc(bits.join(' · '))}</div>
        </div>
        ${isRunning ? '<span class="run-tag"><i></i>running</span>' : ''}
      `;

      card.addEventListener('click', async () => {
        soundEngine.playTypePop();
        await openSession(s.id);
      });

      // Two-step delete: the first click arms the button, the second deletes.
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'session-del';
      del.title = 'Delete this chat';
      del.setAttribute('aria-label', `Delete chat ${s.title || ''}`);
      del.innerHTML = iconSvg('trash', 14);
      let armTimer: Timer | null = null;
      del.addEventListener('click', async (e) => {
        e.stopPropagation();
        soundEngine.playClick();
        if (!del.classList.contains('armed')) {
          del.classList.add('armed');
          del.textContent = 'Delete?';
          del.title = 'Click again to delete this chat for good';
          armTimer = setTimeout(() => {
            del.classList.remove('armed');
            del.innerHTML = iconSvg('trash', 14);
            del.title = 'Delete this chat';
          }, 3000);
          return;
        }
        clearTimeout(armTimer ?? undefined);
        const res = await api.deleteSession(s.id);
        state.sessions = res.sessions || [];
        state.settings.active_session_id = res.activeSessionId;
        renderMessages(res.messages || []);
        renderSessions();
      });

      card.appendChild(del);
      els.sessionsList.appendChild(card);
    }

    if (group.canToggleMore) {
      const more = document.createElement('button');
      more.type = 'button';
      more.className = 'group-more';
      more.textContent = group.showAll ? 'Show less' : `Show ${group.hiddenCount} more`;
      more.addEventListener('click', () => {
        soundEngine.playClick();
        state.sessionGroupsShowAll = toggleGroupFlag(state.sessionGroupsShowAll, group.key, group.showAll);
        renderSessions();
      });
      els.sessionsList.appendChild(more);
    }
  }
}
/* Opens a saved chat and brings back the project, CLI and model it used, so
   the agent keeps working in the same folder the chat is about. */
export async function openSession(sessionId: number | null) {
  const res = await api.selectSession(sessionId);
  state.settings.active_session_id = res.sessionId;
  renderMessages(res.messages || []);
  switchTab('chat');

  const s = state.sessions.find((x) => x.id === sessionId);
  if (!s) return;
  if (s.project_path && s.project_path !== state.settings.project_path) {
    const proj = await api.setProjectFolder(s.project_path);
    if (proj && !('error' in proj)) applyProject(proj);
    else showNotice(`Project folder of this chat was not found: ${s.project_path}`);
  }
  const provider = state.providers.find((p) => p.id === s.provider && p.available);
  if (provider && provider.id !== state.settings.provider) {
    state.settings.provider = provider.id;
    state.settings.model =
      s.model && provider.models?.some((m) => m.id === s.model) ? s.model : provider.models?.[0]?.id || 'default';
    renderProviderDropdown();
    renderModelDropdown();
    api.saveSettings({ provider: state.settings.provider, model: state.settings.model });
    refreshTools();
  } else if (
    provider &&
    s.model &&
    provider.models?.some((m) => m.id === s.model) &&
    s.model !== state.settings.model
  ) {
    state.settings.model = s.model;
    renderModelDropdown();
    api.saveSettings({ model: state.settings.model });
  }
}
export async function newChat() {
  soundEngine.playClick();
  const res = await api.createSession({
    title: 'New chat',
    project_path: state.settings.project_path,
    provider: state.settings.provider,
    model: state.settings.model
  });
  state.sessions = res.sessions || [];
  state.settings.active_session_id = res.session.id;
  renderMessages([]);
  switchTab('chat');
  els.chatInput.focus();
}
export function bindSessions(): void {
  els.chatSearch.addEventListener('input', () => {
    state.chatQuery = els.chatSearch.value;
    renderSessions();
  });
  els.btnNewSession.addEventListener('click', newChat);
  els.btnHistoryNew.addEventListener('click', newChat);
}
