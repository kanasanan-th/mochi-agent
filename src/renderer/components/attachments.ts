import { iconSvg } from '../libs/icons';
import { soundEngine } from '../libs/sound';
import { state } from '../store/state';
import { els } from '../store/elements';
import { esc, fmtSize } from '../utils/format';
import { MAX_ATTACHED } from '../store/constants';
import { showNotice } from './notice';
import { api } from '../libs/api';
import { closePopups } from './popup-menu';
import { setChatOpen, switchTab } from '../pages/shell';
import { slime } from '../store/slime';
import { finishToast, showToast } from './toast';
import type { AttachedFile, CaptureResult } from '../../shared/types/slime-api';

export function renderAttachments() {
  els.attachments.innerHTML = '';
  els.attachments.classList.toggle('hidden', state.attached.length === 0);
  for (const f of state.attached) {
    const chip = document.createElement('span');
    chip.className = 'file-chip';
    chip.title = f.path;
    chip.innerHTML = `${f.thumb ? `<img class="thumb" alt="" src="${esc(f.thumb)}">` : ''}<span class="name">${esc(f.name)}</span><span class="size">${fmtSize(f.size)}</span>`;
    const x = document.createElement('button');
    x.type = 'button';
    x.setAttribute('aria-label', `Remove ${f.name}`);
    x.innerHTML = iconSvg('close', 12);
    x.addEventListener('click', () => {
      state.attached = state.attached.filter((a) => a.path !== f.path);
      renderAttachments();
    });
    chip.appendChild(x);
    els.attachments.appendChild(chip);
  }
}
export function addFiles(list: AttachedFile[] | null | undefined) {
  let skipped = 0;
  for (const f of list || []) {
    if (state.attached.some((a) => a.path === f.path)) continue;
    if (state.attached.length >= MAX_ATTACHED) {
      skipped++;
      continue;
    }
    state.attached.push(f);
  }
  if (skipped) showNotice(`At most ${MAX_ATTACHED} files per message; ${skipped} not added.`);
  renderAttachments();
  if (list?.length) soundEngine.playTypePop();
}
export async function addFilesFromDialog() {
  addFiles(await api.pickFiles());
}
/* Pictures as context: a screenshot of this screen (Mochi hides for a moment),
   the clipboard, or an image pasted into the box. Nothing is sent until the
   user sends the message, and the chip shows exactly what will go. */
export function takeCapture(res: CaptureResult | null | undefined) {
  if (res?.files?.length) {
    addFiles(res.files);
    if (!state.settings.chat_open) els.chatInput?.focus();
  } else if (res?.error) {
    showNotice(res.error);
  }
}
export async function attachScreenshot() {
  closePopups();
  takeCapture(await api.captureScreen());
}
export async function attachClipboardImage() {
  closePopups();
  takeCapture(await api.captureClipboard());
}
// Drop files anywhere on the open chat.
let dragDepth = 0;
export const hasFiles = (e: DragEvent) => [...(e.dataTransfer?.types || [])].includes('Files');
// Feeding files: drop them on the slime (or on the open chat).
export async function feedFiles(dataTransfer: DataTransfer | null) {
  const paths = [...(dataTransfer?.files || [])].map((f) => api.pathForFile(f)).filter(Boolean);
  const files = await api.describeFiles(paths);
  if (!files.length) return;
  addFiles(files);
  slime.eat();
  soundEngine.playClick();
  if (!state.settings.chat_open) {
    showToast(`Took ${files.length} file${files.length === 1 ? '' : 's'}: ${files.map((f) => f.name).join(', ')}`);
    finishToast(`Took ${files.length} file${files.length === 1 ? '' : 's'}`);
  }
}
export function bindAttachments(): void {
  api.onCaptureAttached?.((res) => {
    takeCapture(res);
    if (state.activeTab !== 'chat') switchTab('chat');
    setChatOpen(true);
  });
  els.chatInput.addEventListener('paste', async (e) => {
    const item = [...(e.clipboardData?.items || [])].find((i) => i.kind === 'file' && i.type.startsWith('image/'));
    if (!item) return;
    e.preventDefault();
    const file = item.getAsFile();
    if (file) takeCapture(await api.saveImage(new Uint8Array(await file.arrayBuffer())));
  });
  document.addEventListener('keydown', (e) => {
    if (
      (e.ctrlKey || e.metaKey) &&
      e.key.toLowerCase() === 'u' &&
      state.settings.chat_open &&
      state.activeTab === 'chat'
    ) {
      e.preventDefault();
      addFilesFromDialog();
    }
  });
  els.chatPanel.addEventListener('dragenter', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    dragDepth++;
    els.chatPanel.classList.add('dropping');
  });
  els.chatPanel.addEventListener('dragover', (e) => {
    if (hasFiles(e)) e.preventDefault();
  });
  els.chatPanel.addEventListener('dragleave', () => {
    dragDepth = Math.max(0, dragDepth - 1);
    if (!dragDepth) els.chatPanel.classList.remove('dropping');
  });
  els.chatPanel.addEventListener('drop', async (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    dragDepth = 0;
    els.chatPanel.classList.remove('dropping');
    feedFiles(e.dataTransfer);
  });
  els.slimeZone.addEventListener('dragenter', (e) => {
    if (hasFiles(e)) e.preventDefault();
  });
  els.slimeZone.addEventListener('dragover', (e) => {
    if (hasFiles(e)) e.preventDefault();
  });
  els.slimeZone.addEventListener('drop', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    feedFiles(e.dataTransfer);
  });
}
