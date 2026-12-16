import { iconSvg } from '../libs/icons';
import { els } from '../store/elements';
import { closeSlash } from './slash-menu';
import { closeAllDropdowns } from './dropdown';
import { esc } from '../utils/format';
import type { MenuItemOptions } from '../types/ui';

export function closePopups() {
  for (const [menu, btn] of [
    [els.plusMenu, els.btnPlus],
    [els.modeMenu, els.btnMode],
    [els.toolsMenu, els.btnTools],
    [els.playbookMenu, els.btnPlaybook]
  ]) {
    menu.classList.add('hidden');
    btn.setAttribute('aria-expanded', 'false');
  }
  closeSlash();
}
export const popupOpen = () =>
  [els.plusMenu, els.modeMenu, els.toolsMenu, els.playbookMenu, els.slashMenu].some(
    (m) => !m.classList.contains('hidden')
  );
export function togglePopup(menu: HTMLElement, btn: HTMLElement, render: () => void | Promise<void>) {
  const wasHidden = menu.classList.contains('hidden');
  closeAllDropdowns();
  closePopups();
  if (wasHidden) {
    render();
    menu.classList.remove('hidden');
    btn.setAttribute('aria-expanded', 'true');
  }
}
export function menuItem(
  parent: HTMLElement,
  { icon, label, right, onPick, disabled = false, desc = null, selected = false }: MenuItemOptions
) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = `mi${desc ? ' desc' : ''}${selected ? ' on' : ''}`;
  b.setAttribute('role', 'menuitem');
  b.disabled = disabled;
  const text = desc
    ? `<span class="t"><b>${esc(label)}</b><span>${esc(desc)}</span></span>`
    : `<span>${esc(label)}</span>`;
  b.innerHTML = `${icon ? iconSvg(icon, 15) : ''}${text}${right ? `<span class="r">${esc(right)}</span>` : ''}${
    selected ? `<span class="tick">${iconSvg('check', 14)}</span>` : ''
  }`;
  b.addEventListener('click', (e) => {
    e.stopPropagation();
    closePopups();
    onPick?.();
  });
  parent.appendChild(b);
}
