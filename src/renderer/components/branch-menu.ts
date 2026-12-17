import { state } from '../store/state';
import { dd } from '../store/elements';
import { api } from '../libs/api';
import { addItem, addMenuSep, closeAllDropdowns } from './dropdown';
import { showNotice } from './notice';
import { esc } from '../utils/format';
import type { BranchList } from '../../shared/types/slime-api';

/* The git branch of the project, in the bottom bar. Opening the menu re-reads the branches (they change outside
   Mochi too); picking one runs a plain `git switch` in the main process, which git refuses when changed files
   would be overwritten. Nothing is created, forced or deleted. */

let current: BranchList | null = null;
let seq = 0;

const ago = (sec: number): string => {
  if (!sec) return '';
  const min = Math.max(0, Math.round((Date.now() / 1000 - sec) / 60));
  if (min < 60) return `${min || 1}m`;
  if (min < 60 * 24) return `${Math.round(min / 60)}h`;
  return `${Math.round(min / 60 / 24)}d`;
};

function render(): void {
  const { root, val, btn, menu } = dd.branch;
  const repo = current?.isRepo === true;
  root.classList.toggle('hidden', !repo);
  if (!repo || !current) return;
  const name = current.current || (current.detached ? `@${current.detached}` : 'no branch');
  val.textContent = name;
  btn.title = `Git branch: ${name}${current.changed ? ` (${current.changed} changed files)` : ''}`;
  menu.innerHTML = '';
  if (current.changed > 0) {
    addItem(menu, {
      html: `<span class="dd-left">${current.changed} changed file${current.changed === 1 ? '' : 's'}</span><small>may block a switch</small>`,
      disabled: true
    });
    addMenuSep(menu);
  }
  for (const b of current.branches) {
    addItem(menu, {
      html: `<span class="dd-left">${esc(b.name)}</span><small>${esc(b.current ? 'current' : ago(b.lastCommit))}</small>`,
      selected: b.current,
      title: b.name,
      disabled: state.isBusy,
      onPick: () => void pick(b.name)
    });
  }
  if (!current.branches.length) addItem(menu, { html: '<span class="dd-left">No branches yet</span>', disabled: true });
}

async function pick(branch: string): Promise<void> {
  const projectPath = state.settings.project_path;
  if (!projectPath || state.isBusy || branch === current?.current) return;
  const res = await api.switchBranch({ projectPath, branch });
  if (res.ok) showNotice(`Switched to ${res.branch}`);
  else showNotice(`Could not switch to ${branch}: ${res.error}`);
  await refreshBranches();
}

/* Reads the branches of the current project; the bar hides itself outside a git repository. */
export async function refreshBranches(): Promise<void> {
  const projectPath = state.settings.project_path;
  const mine = ++seq;
  if (!projectPath) {
    current = null;
    render();
    return;
  }
  try {
    const list = await api.listBranches({ projectPath });
    if (mine !== seq) return;
    current = list;
  } catch {
    if (mine !== seq) return;
    current = null;
  }
  render();
}

export function bindBranchMenu(): void {
  /* Re-read when the menu is about to open, so it never shows a stale list. */
  dd.branch.btn.addEventListener('click', () => {
    if (dd.branch.root.classList.contains('open')) void refreshBranches();
  });
  void refreshBranches();
}

export { closeAllDropdowns };
