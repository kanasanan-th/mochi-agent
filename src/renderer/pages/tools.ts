import { iconSvg } from '../libs/icons';
import { soundEngine } from '../libs/sound';
import { state } from '../store/state';
import { els } from '../store/elements';
import { api } from '../libs/api';
import { currentProvider } from '../context/project';
import { esc } from '../utils/format';
import { closePopups, togglePopup } from '../components/popup-menu';
import { useSlash } from '../components/slash-menu';
import { query } from '../utils/dom';
import type { McpEntry } from '../../shared/types/slime-api';

/* A server is on when the user switched it on here, or by default for CLIs that
   load their servers themselves (Codex). Claude Code runs Mochi's jobs in
   restricted mode, which loads none, so there a server is off until switched on. */
const MCP_DEFAULT_ON: Record<string, boolean> = { codex: true };
export const mcpIsOn = (m: McpEntry) => {
  if (m.configuredOff) return false;
  const chosen = state.settings.mcp_on?.[state.settings.provider]?.[m.name];
  return typeof chosen === 'boolean' ? chosen : Boolean(MCP_DEFAULT_ON[state.settings.provider]);
};
export const enabledMcpNames = () => state.toolsData.mcp.filter(mcpIsOn).map((m) => m.name);
export const enabledMcpCount = () => enabledMcpNames().length;
export function renderToolsChip() {
  const hasAny = state.toolsData.mcp.length > 0 || state.toolsData.skills.length > 0;
  els.btnTools.classList.toggle('hidden', !hasAny);
  if (!hasAny) return;
  const n = enabledMcpCount();
  els.btnTools.innerHTML = `${iconSvg('tools', 14)}${state.toolsData.mcp.length ? (n ? `${n} tool${n === 1 ? '' : 's'}` : 'Tools') : 'Skills'}`;
  els.btnTools.title = 'MCP servers and skills available to Mochi';
}
export async function refreshTools() {
  try {
    const res = await api.listTools(state.settings.provider, state.settings.project_path);
    state.toolsData = { mcp: res?.mcp || [], skills: res?.skills || [], commands: res?.commands || [] };
  } catch {
    state.toolsData = { mcp: [], skills: [], commands: [] };
  }
  renderToolsChip();
}
export function setMcpOn(name: string, on: boolean) {
  const all = { ...(state.settings.mcp_on || {}) };
  all[state.settings.provider] = { ...(all[state.settings.provider] || {}), [name]: on };
  state.settings.mcp_on = all;
  api.saveSettings({ mcp_on: all });
  renderToolsChip();
  soundEngine.playTypePop();
}
export function renderToolsMenu() {
  const m = els.toolsMenu;
  m.innerHTML = '';
  const provider = currentProvider();
  const add = (cls: string, html: string) => {
    const d = document.createElement('div');
    d.className = cls;
    d.innerHTML = html;
    m.appendChild(d);
    return d;
  };

  add('hd', `MCP SERVERS · ${esc((provider?.name || '').toUpperCase())}`);
  if (!state.toolsData.mcp.length) {
    add(
      'empty',
      provider && ['claude', 'codex'].includes(provider.id)
        ? 'No MCP servers are set up for this CLI.'
        : 'Mochi cannot list MCP servers for this CLI.'
    );
  }
  for (const s of state.toolsData.mcp) {
    const on = mcpIsOn(s);
    const row = add(
      `mcp-row${on ? '' : ' off'}`,
      `<span class="dot"></span><span class="nm mono">${esc(s.name)}</span><span class="ds">${esc(s.detail || s.source || '')}</span>`
    );
    const sw = document.createElement('button');
    sw.type = 'button';
    sw.className = 'sw';
    sw.setAttribute('role', 'switch');
    sw.setAttribute('aria-checked', String(on));
    sw.setAttribute('aria-label', `${s.name} ${on ? 'on' : 'off'}`);
    sw.disabled = !s.switchable || s.configuredOff;
    sw.title = s.configuredOff
      ? "Turned off in the CLI's own settings"
      : !s.switchable
        ? 'This CLI manages its own servers'
        : '';
    sw.addEventListener('click', (e) => {
      e.stopPropagation();
      setMcpOn(s.name, !on);
      const top = m.scrollTop;
      renderToolsMenu();
      m.scrollTop = top;
    });
    row.appendChild(sw);
  }
  if (state.toolsData.mcp.some((s) => s.switchable)) {
    add(
      'note',
      (state.settings.provider === 'claude' ? 'Off by default for Claude Code. ' : '') +
        'Switches apply to your next message. MCP tools run on their own: Ask mode and the project folder do not limit them.'
    );
  }

  const sep = document.createElement('div');
  sep.className = 'sep';
  m.appendChild(sep);
  add('hd', `SKILLS · ${state.toolsData.skills.length}`);
  if (!state.toolsData.skills.length) add('empty', 'No skills found in your skill folders.');
  for (const sk of state.toolsData.skills) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'mi';
    b.setAttribute('role', 'menuitem');
    b.title = sk.description || sk.name;
    b.innerHTML = `<span class="nm">/${esc(sk.name)}</span><span class="ds">${esc(sk.description)}</span>`;
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      closePopups();
      useSlash(`/${sk.name} `);
    });
    m.appendChild(b);
  }
  if (state.toolsData.skills.length) add('note', 'Pick a skill to start a message with it.');
}
// Long-term memory: what Mochi saved from chats, always visible and deletable.
export function noteRemembered(items: string[]) {
  const div = document.createElement('div');
  div.className = 'memory-note';
  div.innerHTML = `${iconSvg('check', 12)}<span>Remembered: ${esc(items.join(' · '))}</span><button type="button" class="link">Manage</button>`;
  query(div, 'button', HTMLButtonElement).addEventListener('click', () =>
    togglePopup(els.toolsMenu, els.btnTools, renderMemoryMenu)
  );
  els.chatMessages.appendChild(div);
  els.chatMessages.scrollTop = els.chatMessages.scrollHeight;
}
export async function renderMemoryMenu() {
  const m = els.toolsMenu;
  const data = await api.listMemories();
  m.innerHTML = '';
  const add = (cls: string, html: string) => {
    const d = document.createElement('div');
    d.className = cls;
    d.innerHTML = html;
    m.appendChild(d);
    return d;
  };
  add('hd', `MEMORY · ${data.items.length}`);
  const row = add('mcp-row', `<span class="nm">Remember things from chats</span>`);
  const sw = document.createElement('button');
  sw.type = 'button';
  sw.className = 'sw';
  sw.setAttribute('role', 'switch');
  sw.setAttribute('aria-checked', String(data.enabled));
  sw.addEventListener('click', async (e) => {
    e.stopPropagation();
    await api.setMemoryEnabled(!data.enabled);
    renderMemoryMenu();
  });
  row.appendChild(sw);
  if (!data.items.length)
    add('empty', 'Nothing saved yet. Tell Mochi a lasting preference, e.g. "remember that I prefer Thai replies".');
  for (const it of data.items) {
    const scope = it.project_path ? it.project_path.split(/[\\/]/).filter(Boolean).pop() : 'everywhere';
    const r = add('mcp-row', `<span class="nm">${esc(it.text)}</span><span class="ds">${esc(scope)}</span>`);
    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'link';
    del.textContent = 'Forget';
    del.addEventListener('click', async (e) => {
      e.stopPropagation();
      await api.deleteMemory(it.id);
      renderMemoryMenu();
    });
    r.appendChild(del);
  }
  if (data.items.length) {
    const clr = document.createElement('button');
    clr.type = 'button';
    clr.className = 'mi';
    clr.innerHTML = '<span class="nm">Forget everything</span>';
    clr.addEventListener('click', async (e) => {
      e.stopPropagation();
      await api.clearMemories();
      renderMemoryMenu();
    });
    m.appendChild(clr);
  }
  add(
    'note',
    'Notes are sent with your messages to the CLI you pick. They are never created from attached files or tool output.'
  );
}
export function bindTools(): void {
  els.btnTools.addEventListener('click', (e) => {
    e.stopPropagation();
    togglePopup(els.toolsMenu, els.btnTools, renderToolsMenu);
  });
}
