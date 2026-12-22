/* Under a reply that changed code: the documents to look at, and one button that asks the agent to update them. */
import type { MessageChanges } from '../../shared/types/slime-api';
import { widgetContext } from '../context/widget-context';
import { docHintsOf, hintText, updateRequest } from '../logic/doc-hints';
import { state } from '../store/state';
import { showNotice } from './notice';
import { el, widgetButton } from './widget-dom';

export function docHintsCard(changes: MessageChanges | null | undefined): HTMLElement | null {
  const hints = docHintsOf(changes);
  if (!hints.length) return null;
  const w = el('div', 'mochi-widget mw-docs-hint');
  w.setAttribute('role', 'group');
  w.setAttribute('aria-label', 'เอกสารที่อาจไม่ตรงกับโค้ดแล้ว');
  w.append(el('div', 'mw-title', `เอกสารที่อาจไม่ตรงกับโค้ดแล้ว ${hints.length} ไฟล์`));
  for (const h of hints) {
    const row = el('div', 'hp-worker');
    const link = el('button', 'hp-file', h.doc);
    link.type = 'button';
    link.title = 'เปิดไฟล์ในแผงด้านขวา';
    link.addEventListener('click', (e) => {
      e.stopPropagation();
      widgetContext.openFile?.(h.doc);
    });
    row.append(link, el('span', 'hp-sub', hintText(h)));
    w.append(row);
  }
  const bar = el('div', 'mw-bar');
  bar.append(
    widgetButton('ให้ Agent อัปเดตเอกสาร', '', () => {
      if (state.settings.mode === 'ask') showNotice('สลับเป็นโหมด Edit ก่อน เพราะโหมด Ask แก้ไฟล์ไม่ได้');
      else widgetContext.send(updateRequest(hints));
    })
  );
  w.append(bar);
  return w;
}
