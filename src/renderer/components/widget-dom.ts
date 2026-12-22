/* Small DOM builders shared by the interactive blocks of a reply. Text is always written with textContent. */
export const el = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  cls?: string,
  text?: string
): HTMLElementTagNameMap[K] => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
};

export function widgetButton(
  label: string,
  cls: string | undefined,
  onClick: (b: HTMLButtonElement) => void
): HTMLButtonElement {
  const b = el('button', `mw-btn ${cls || ''}`.trim(), label);
  b.type = 'button';
  b.addEventListener('click', (e) => {
    e.stopPropagation();
    onClick(b);
  });
  return b;
}
