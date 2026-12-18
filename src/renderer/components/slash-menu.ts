import { state } from '../store/state';
import { setMode } from './composer-menus';
import { newChat } from '../pages/sessions';
import { addFilesFromDialog, attachScreenshot } from './attachments';
import { switchTab } from '../pages/shell';
import { togglePopup } from './popup-menu';
import { els } from '../store/elements';
import { renderPlaybookMenu } from '../pages/playbook';
import { renderCompanionMenu } from '../pages/companion';
import { startQuickFocus } from '../pages/productivity';
import { setInspectorTab } from './right-inspector';
import { renderMemoryMenu, renderToolsMenu } from '../pages/tools';
import { esc } from '../utils/format';
import { closeAllDropdowns } from './dropdown';
import { autoGrowInput } from './composer';
import { slashAtCaret } from '../../shared/mentions';
import type { BuiltinCommand, SlashItem } from '../types/ui';

/* Slash commands: typing "/" at the start of the box lists Mochi's own
   commands, the CLI's custom commands and skills. */
export const BUILTIN_COMMANDS: BuiltinCommand[] = [
  { name: 'ask', description: 'Switch to Ask mode (read-only)', run: () => setMode('ask') },
  { name: 'edit', description: 'Switch to Edit mode', run: () => setMode('edit') },
  { name: 'new', description: 'Start a new chat', run: () => newChat() },
  { name: 'files', description: 'Add files to this message', run: () => addFilesFromDialog() },
  { name: 'screenshot', description: 'Attach a screenshot of this screen', run: () => attachScreenshot() },
  { name: 'jobs', description: 'Show running and past jobs', run: () => switchTab('jobs') },
  { name: 'chats', description: 'Show your chats', run: () => switchTab('history') },
  {
    name: 'playbook',
    description: 'Plan, mock up, build and verify a feature step by step',
    run: () => togglePopup(els.playbookMenu, els.btnPlaybook, renderPlaybookMenu)
  },
  {
    name: 'achievements',
    description: 'See your achievements and bestiary',
    run: () => {
      switchTab('achievements');
    }
  },
  {
    name: 'companion',
    description: 'Choose when Mochi speaks up while idle',
    run: () => togglePopup(els.toolsMenu, els.btnTools, renderCompanionMenu)
  },
  {
    name: 'memory',
    description: 'See and edit what Mochi remembers',
    run: () => togglePopup(els.toolsMenu, els.btnTools, renderMemoryMenu)
  },
  {
    name: 'focus',
    description: 'Open Focus view and start a 25m Pomodoro session',
    run: () => {
      switchTab('productivity');
      startQuickFocus();
    }
  },
  {
    name: 'test',
    description: 'Open Playwright Tests, Auth Profiles and Video Replay',
    run: () => setInspectorTab('pw')
  },
  {
    name: 'browser',
    description: 'Open Mochi Built-in Browser in the right pane',
    run: () => {
      switchTab('chat');
      setInspectorTab('browser');
    }
  },
  {
    name: 'plugins',
    description: 'Open Plugin Studio (Skills, MCP, Instructions, Bundles)',
    run: () => switchTab('plugins')
  },
  {
    name: 'tools',
    description: 'Choose MCP servers and skills',
    run: () => togglePopup(els.toolsMenu, els.btnTools, renderToolsMenu)
  }
];
export const slashOpen = () => !els.slashMenu.classList.contains('hidden');
export function closeSlash() {
  els.slashMenu.classList.add('hidden');
  state.slashItems = [];
}
export function slashCandidates(query: string): SlashItem[] {
  const q = query.toLowerCase();
  const all: SlashItem[] = [
    ...BUILTIN_COMMANDS.map((c): SlashItem => ({ ...c, kind: 'built-in' })),
    ...state.toolsData.commands.map((c): SlashItem => ({ ...c, kind: 'command' })),
    ...state.toolsData.skills.map((c): SlashItem => ({ ...c, kind: 'skill' }))
  ];
  const seen = new Set<string>();
  return all
    .filter((c) => !seen.has(c.name) && seen.add(c.name))
    .filter((c) => c.name.toLowerCase().includes(q))
    .sort((a, b) => Number(b.name.toLowerCase().startsWith(q)) - Number(a.name.toLowerCase().startsWith(q)))
    .slice(0, 12);
}
export function renderSlash() {
  const m = els.slashMenu;
  m.innerHTML = '';
  const hd = document.createElement('div');
  hd.className = 'hd';
  hd.textContent = 'COMMANDS';
  m.appendChild(hd);
  state.slashItems.forEach((c, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `mi slash${i === state.slashIndex ? ' active' : ''}`;
    b.setAttribute('role', 'option');
    b.setAttribute('aria-selected', String(i === state.slashIndex));
    b.innerHTML = `<span class="nm">/${esc(c.name)}</span><span class="ds">${esc(c.description || '')}</span><span class="tg">${esc(c.kind)}</span>`;
    b.addEventListener('mousedown', (e) => e.preventDefault());
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      pickSlash(c);
    });
    m.appendChild(b);
  });
  const foot = document.createElement('div');
  foot.className = 'note';
  foot.textContent = '↑↓ choose · Tab or Enter to use · Esc to close';
  m.appendChild(foot);
  m.querySelector('.active')?.scrollIntoView({ block: 'nearest' });
}
let activeSlashStart = 0;

export function updateSlash() {
  const val = els.chatInput.value;
  const caret = els.chatInput.selectionStart ?? val.length;
  const hit = slashAtCaret(val, caret);
  if (!hit) {
    closeSlash();
    return;
  }
  activeSlashStart = hit.start;
  state.slashItems = slashCandidates(hit.query);
  if (!state.slashItems.length) {
    closeSlash();
    return;
  }
  state.slashIndex = Math.min(state.slashIndex, state.slashItems.length - 1);
  closeAllDropdowns();
  for (const [menu, btn] of [
    [els.plusMenu, els.btnPlus],
    [els.modeMenu, els.btnMode],
    [els.toolsMenu, els.btnTools]
  ]) {
    menu.classList.add('hidden');
    btn.setAttribute('aria-expanded', 'false');
  }
  renderSlash();
  els.slashMenu.classList.remove('hidden');
}
export function useSlash(text: string) {
  els.chatInput.value = text;
  autoGrowInput();
  els.chatInput.focus();
  els.chatInput.setSelectionRange(text.length, text.length);
  closeSlash();
}
export function pickSlash(c: SlashItem) {
  const val = els.chatInput.value;
  const caret = els.chatInput.selectionStart ?? val.length;
  const isAtStart = activeSlashStart === 0 && val.slice(0, activeSlashStart).trim() === '';
  closeSlash();
  if (c.kind === 'built-in' && isAtStart) {
    els.chatInput.value = '';
    autoGrowInput();
    c.run?.();
  } else {
    const before = val.slice(0, activeSlashStart);
    const after = val.slice(caret);
    const inserted = `/${c.name} `;
    const next = `${before}${inserted}${after.startsWith(' ') ? after.slice(1) : after}`;
    const pos = before.length + inserted.length;
    els.chatInput.value = next;
    autoGrowInput();
    els.chatInput.focus();
    els.chatInput.setSelectionRange(pos, pos);
  }
}
export function startSlash() {
  state.slashIndex = 0;
  els.chatInput.focus();
  els.chatInput.value = '/';
  autoGrowInput();
  updateSlash();
}
// Returns true when the key was used by the open command list.
export function handleSlashKey(e: KeyboardEvent) {
  if (!slashOpen() || e.isComposing) return false;
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    state.slashIndex =
      (state.slashIndex + (e.key === 'ArrowDown' ? 1 : -1) + state.slashItems.length) % state.slashItems.length;
    renderSlash();
    return true;
  }
  if (e.key === 'Enter' || e.key === 'Tab') {
    e.preventDefault();
    const c = state.slashItems[state.slashIndex];
    if (c) pickSlash(c);
    return true;
  }
  if (e.key === 'Escape') {
    e.preventDefault();
    closeSlash();
    return true;
  }
  return false;
}
