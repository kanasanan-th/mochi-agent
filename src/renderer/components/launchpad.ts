import { buildLaunchpadData } from '../logic/launchpad';
import { soundEngine } from '../libs/sound';
import { state } from '../store/state';
import { fmtDate } from '../utils/format';

export interface LaunchpadCallbacks {
  onFillPrompt: (prompt: string) => void;
  onOpenSession: (sessionId: number) => void;
  onPickProject: () => void;
}

function makeEl<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = ''): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

/* Builds the Dev Launchpad shown when a chat has no messages yet. Uses textContent
   everywhere so project names and saved chat titles are never parsed as HTML. */
export function buildLaunchpadNode(callbacks: LaunchpadCallbacks): HTMLElement {
  const data = buildLaunchpadData({
    projectPath: state.settings.project_path,
    scopePath: state.settings.scope_path,
    mode: state.settings.mode,
    activeSessionId: state.settings.active_session_id,
    sessions: state.sessions
  });

  const root = makeEl('div', 'empty-state launchpad');

  const head = makeEl('div', 'lp-head');
  head.appendChild(makeEl('b', 'lp-title', data.hasProject ? `Ready in ${data.projectName}` : 'No project selected'));

  const sub = makeEl('p', 'lp-sub');
  if (data.hasProject) {
    const modeLabel = data.mode === 'ask' ? 'Ask (read-only)' : 'Edit (can modify files)';
    sub.textContent = `Scope: ${data.projectName} / ${data.scopeLabel} · ${modeLabel}`;
  } else {
    sub.textContent = 'Choose a project folder below. Until then Mochi answers questions without touching any files.';
  }
  head.appendChild(sub);
  root.appendChild(head);

  const pills = makeEl('div', 'lp-pills');
  for (const pill of data.pills) {
    const btn = makeEl('button', `lp-pill${pill.action === 'pick-project' ? ' primary' : ''}`, pill.label);
    btn.type = 'button';
    btn.addEventListener('click', () => {
      soundEngine.playClick();
      if (pill.action === 'pick-project') callbacks.onPickProject();
      else callbacks.onFillPrompt(pill.prompt);
    });
    pills.appendChild(btn);
  }
  root.appendChild(pills);

  if (data.recentSessions.length > 0) {
    const box = makeEl('div', 'lp-recent');
    box.appendChild(makeEl('div', 'lp-recent-hd', `Recent in ${data.projectName}`));
    for (const s of data.recentSessions) {
      const row = makeEl('button', 'lp-recent-item');
      row.type = 'button';
      row.title = s.title || 'Chat';
      row.appendChild(makeEl('span', 'lp-recent-title', s.title || 'Chat'));
      row.appendChild(makeEl('span', 'lp-recent-date', fmtDate(s.updated_at)));
      row.addEventListener('click', () => {
        soundEngine.playTypePop();
        callbacks.onOpenSession(s.id);
      });
      box.appendChild(row);
    }
    root.appendChild(box);
  }

  const hints = makeEl('div', 'lp-hints');
  const pairs: readonly [string, string][] = [
    ['@', 'mention file'],
    ['/', 'skills & commands'],
    ['Ctrl+Alt+S', 'screenshot']
  ];
  for (const [key, desc] of pairs) {
    const item = makeEl('span', 'lp-hint');
    item.append(makeEl('kbd', 'lp-kbd', key), document.createTextNode(` ${desc}`));
    hints.appendChild(item);
  }
  root.appendChild(hints);

  return root;
}
