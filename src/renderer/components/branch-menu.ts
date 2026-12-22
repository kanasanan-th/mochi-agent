import { state } from '../store/state';
import { dd } from '../store/elements';
import { api } from '../libs/api';
import { addItem, addMenuSep, closeAllDropdowns } from './dropdown';
import { showNotice } from './notice';
import { esc } from '../utils/format';
import { iconSvg } from '../libs/icons';
import type { BranchList } from '../../shared/types/slime-api';
import type { PolicyStatus } from '../../shared/types/worktree';

/* The git branch of the project, in the bottom bar. Opening the menu re-reads the branches (they change outside
   Mochi too); picking one runs a plain `git switch` in the main process, which git refuses when changed files
   would be overwritten. Nothing is created, forced or deleted. */

let current: BranchList | null = null;
let policy: PolicyStatus | null = null;
let seq = 0;

const ago = (sec: number): string => {
  if (!sec) return '';
  const min = Math.max(0, Math.round((Date.now() / 1000 - sec) / 60));
  if (min < 60) return `${min || 1}m`;
  if (min < 60 * 24) return `${Math.round(min / 60)}h`;
  return `${Math.round(min / 60 / 24)}d`;
};

function policyText(): { text: string; action?: string; title: string; bad?: boolean; onPick?: () => void } | null {
  if (!policy) return null;
  if (policy.status === 'invalid') {
    return {
      text: `Policy file has an error: ${policy.error ?? 'unreadable'}`,
      title: `Edit jobs are refused until ${policy.file} is fixed`,
      bad: true
    };
  }
  if (policy.status === 'ok') {
    const parts = [
      policy.protectedPaths.length ? `${policy.protectedPaths.length} protected` : '',
      policy.blockedCommands.length
        ? `${policy.blockedCommands.length} blocked command${policy.blockedCommands.length === 1 ? '' : 's'}`
        : '',
      policy.requireChecks.length
        ? `${policy.requireChecks.length} required check${policy.requireChecks.length === 1 ? '' : 's'}`
        : ''
    ].filter(Boolean);
    return {
      text: `Policy: ${parts.join(', ') || 'no rules'}`,
      title: `Rules from ${policy.file} (shared with the team through git)`
    };
  }
  return {
    text: 'None. Protect files and require checks with a shared policy file.',
    action: 'Create an example policy file',
    title: `Creates ${policy.file} with an example you can edit (protected files, blocked commands)`,
    onPick: () => void createPolicy()
  };
}

async function createPolicy(): Promise<void> {
  const projectPath = state.settings.project_path;
  if (!projectPath) return;
  const res = await api.createPolicyExample({ projectPath });
  showNotice(
    res.ok
      ? 'Created .mochi/policy.json. Edit it, then commit it to share it with your team.'
      : `Could not create the policy: ${res.error}`
  );
  await refreshBranches();
}

function render(): void {
  const { root, val, btn, menu } = dd.branch;
  const repo = current?.isRepo === true;
  root.classList.toggle('hidden', !repo);
  if (!repo || !current) return;
  const name = current.current || (current.detached ? `@${current.detached}` : 'no branch');
  val.textContent = name;
  /* The chip says, without opening the menu, that Edit jobs run in their own branch and whether the policy has a problem. */
  let badge = btn.querySelector<HTMLElement>('.dd-badge');
  if (!badge) {
    badge = document.createElement('span');
    badge.className = 'dd-badge';
    val.after(badge);
  }
  const wantsIsolation = Boolean(state.settings.use_worktree || policy?.requireWorktree);
  const policyBad = policy?.status === 'invalid';
  badge.classList.toggle('hidden', !wantsIsolation && !policyBad);
  badge.classList.toggle('bad', policyBad);
  badge.innerHTML = iconSvg(policyBad ? 'alert' : 'shield', 12);
  badge.title = policyBad
    ? 'The project policy file has an error: Edit jobs are refused until it is fixed'
    : 'Edit jobs run in their own branch';
  btn.title = `Git branch: ${name}${current.changed ? ` (${current.changed} changed files)` : ''}${wantsIsolation ? ' · Edit jobs run in their own branch' : ''}`;
  menu.innerHTML = '';
  const isolated = Boolean(state.settings.use_worktree || policy?.requireWorktree);
  addItem(menu, {
    html: `<span class="dd-left">Separate branch for each Edit job</span>`,
    checked: isolated,
    disabled: policy?.requireWorktree === true,
    title: policy?.requireWorktree
      ? 'Required by the project policy'
      : 'Each Edit job works in its own git branch and folder, so it never changes the folder you are working in',
    onPick: () => {
      state.settings.use_worktree = !state.settings.use_worktree;
      void api.saveSettings({ use_worktree: state.settings.use_worktree });
      render();
    }
  });
  const policyLine = policyText();
  if (policyLine) {
    const box = document.createElement('div');
    box.className = `dd-note${policyLine.bad ? ' bad' : ''}`;
    box.title = policyLine.title;
    box.innerHTML = `<span class="dd-note-title">Project policy</span><span>${esc(policyLine.text)}</span>`;
    menu.appendChild(box);
    if (policyLine.action && policyLine.onPick) {
      addItem(menu, {
        html: `<span class="dd-left">${esc(policyLine.action)}</span>`,
        title: policyLine.title,
        onPick: policyLine.onPick
      });
    }
  }
  addMenuSep(menu);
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
    policy = null;
    render();
    return;
  }
  try {
    const [list, pol] = await Promise.all([api.listBranches({ projectPath }), api.getPolicyStatus({ projectPath })]);
    if (mine !== seq) return;
    current = list;
    policy = pol;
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
