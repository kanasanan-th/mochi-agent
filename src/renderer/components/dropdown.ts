import { state } from '../store/state';
import { dd } from '../store/elements';
import type { DropdownItemOptions, DropdownRef } from '../types/ui';

// ---------------------------------------------------------------------------
// Dropdowns
// ---------------------------------------------------------------------------
export function closeAllDropdowns() {
  for (const d of Object.values(dd)) {
    d.root.classList.remove('open');
    d.menu.classList.add('hidden');
  }
  state.openDropdown = null;
}
export function toggleDropdown(d: DropdownRef) {
  const wasOpen = d.root.classList.contains('open');
  closeAllDropdowns();
  if (!wasOpen) {
    d.root.classList.add('open');
    d.menu.classList.remove('hidden');
    state.openDropdown = d.root;
  }
}
export function addItem(
  menu: HTMLElement,
  { html, selected = false, checked, disabled = false, title = '', onPick }: DropdownItemOptions
) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = `dd-item${selected ? ' selected' : ''}`;
  btn.disabled = disabled;
  if (title) btn.title = title;
  if (checked !== undefined) {
    btn.classList.add('dd-check');
    btn.setAttribute('role', 'menuitemcheckbox');
    btn.setAttribute('aria-checked', String(checked));
    btn.innerHTML = `<span class="dd-box${checked ? ' on' : ''}" aria-hidden="true">${checked ? '✓' : ''}</span>${html}`;
  } else btn.innerHTML = html;
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    onPick?.();
    closeAllDropdowns();
  });
  menu.appendChild(btn);
}
export function addMenuSep(menu: HTMLElement) {
  const sep = document.createElement('div');
  sep.className = 'dd-sep';
  menu.appendChild(sep);
}
export function bindDropdown(): void {
  for (const d of Object.values(dd)) {
    d.btn.addEventListener('click', (e) => {
      e.stopPropagation();
      toggleDropdown(d);
    });
  }
  document.addEventListener('click', (e) => {
    const target = e.target;
    if (state.openDropdown && !(target instanceof Node && state.openDropdown.contains(target))) closeAllDropdowns();
  });
}
