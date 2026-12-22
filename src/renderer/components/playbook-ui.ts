/* Draws the interactive blocks of a reply (questions, plan, mock-up canvas).
   Model text is only ever written with textContent, never as HTML. The one
   exception is a mock-up page, which is sanitised and shown in a sandboxed,
   script-free, network-free iframe. */
import DOMPurify from 'dompurify';
import { parseNextBlock, validateHelpers } from '../logic/helpers';
import { helperReport, nextSteps } from './helper-card';
import { el, widgetButton as button } from './widget-dom';
import {
  BLOCK_TYPES,
  formatAnswers,
  formatCanvasDecision,
  formatPlanDecision,
  missingRequired,
  parseBlock
} from '../logic/playbook';
import type {
  AskAnswer,
  AskAnswers,
  AskBlock,
  BlockType,
  CanvasBlock,
  PlanBlock,
  WidgetContext
} from '../types/playbook.types';

// A separate DOMPurify instance so its strict rules never touch chat Markdown.
const purify = DOMPurify(window);
const FORBID_TAGS = [
  'script',
  'iframe',
  'object',
  'embed',
  'form',
  'input',
  'button',
  'textarea',
  'select',
  'link',
  'meta',
  'base',
  'audio',
  'video',
  'source',
  'frame',
  'frameset'
];
const URL_ATTRS = ['src', 'href', 'xlink:href', 'action', 'formaction', 'poster', 'background', 'data'];
const BAD_CSS = /url\s*\(|@import|expression\s*\(|behavior\s*:|-moz-binding/i;

purify.addHook('afterSanitizeAttributes', (node) => {
  for (const a of URL_ATTRS) {
    if (!node.hasAttribute?.(a)) continue;
    const v = (node.getAttribute(a) ?? '').trim();
    // Only in-page anchors and small embedded images are allowed: nothing can be fetched.
    if (!(v.startsWith('#') || /^data:image\/(png|jpe?g|gif|webp|svg\+xml);/i.test(v))) node.removeAttribute(a);
  }
  if (node.hasAttribute?.('style') && BAD_CSS.test(node.getAttribute('style') ?? '')) node.removeAttribute('style');
  if (node.tagName === 'A') node.removeAttribute('target');
});
purify.addHook('uponSanitizeElement', (node, data) => {
  if (data.tagName === 'style' && BAD_CSS.test(node.textContent || '')) node.textContent = '';
});

export function sanitizeMockup(html: unknown): string {
  return purify.sanitize(String(html ?? ''), { FORBID_TAGS, FORBID_ATTR: ['srcset', 'ping'], ALLOW_DATA_ATTR: false });
}

const FRAME_CSS = `
  :root { color-scheme: light; }
  * { box-sizing: border-box; }
  body { margin: 0; padding: 16px; font: 14px/1.5 system-ui, "Segoe UI", "Noto Sans Thai", sans-serif; color: #1b2430; background: #fff; }
`;

// The document shown in the preview: its own CSP allows no scripts and no network at all.
export function frameDocument(html: unknown): string {
  const body = sanitizeMockup(html);
  return (
    '<!doctype html><html><head><meta charset="utf-8">' +
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; img-src data:; font-src data:">' +
    `<style>${FRAME_CSS}</style></head><body>${body}</body></html>`
  );
}

// Disables everything in a widget once it has been answered (or is out of date), collapsing it cleanly instead of dimming.
export function lockWidget(w: HTMLElement, summaryText?: string): void {
  if (w.dataset.locked === '1') return;
  w.dataset.locked = '1';
  w.classList.add('locked');
  for (const c of w.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLButtonElement>(
    'input, textarea, button.mw-btn'
  ))
    c.disabled = true;

  if (summaryText !== undefined || w.classList.contains('mw-ask')) {
    w.classList.add('collapsed');
    const titleText = w.querySelector('.mw-title')?.textContent?.trim() || 'คำถาม';
    const sum = el('button', 'mw-collapse-head');
    sum.type = 'button';
    sum.setAttribute('aria-expanded', 'false');
    const label = summaryText ? `✓ ${titleText} — ${summaryText}` : `✓ ${titleText} (ตอบแล้ว)`;
    const chev = el('span', 'mw-collapse-chev', '▸');
    sum.append(el('span', 'mw-collapse-txt', label), chev);
    sum.addEventListener('click', (e) => {
      e.stopPropagation();
      const isCollapsed = w.classList.toggle('collapsed');
      sum.setAttribute('aria-expanded', String(!isCollapsed));
      chev.textContent = isCollapsed ? '▸' : '▾';
    });
    w.prepend(sum);
  }
}

export function lockOldWidgets(container: ParentNode): void {
  const bubbles = [...container.querySelectorAll<HTMLElement>('.bubble')];
  const last = bubbles[bubbles.length - 1];
  for (const w of container.querySelectorAll<HTMLElement>('.mochi-widget'))
    if (!w.closest('.helper-bubble') && (!last || !last.contains(w))) lockWidget(w); // the live helper card manages itself
}

function askWidget(data: AskBlock, ctx: WidgetContext): HTMLElement {
  const w = el('div', 'mochi-widget mw-ask');
  w.appendChild(el('div', 'mw-title', data.title || 'ขอถามก่อน'));
  const answers: AskAnswers = {};
  const status = el('div', 'mw-status');
  for (const q of data.questions) {
    const box = el('div', 'mw-q');
    box.appendChild(el('div', 'mw-q-text', q.text + (q.required ? '' : ' (ไม่บังคับ)')));
    const a: AskAnswer = (answers[q.id] = { values: [], other: '' });
    /* One shared name per question, so the browser lets a single-choice question have only one selected radio. */
    const group = `${q.id}-${Math.random().toString(36).slice(2, 7)}`;
    const radios: HTMLInputElement[] = [];
    let other: HTMLTextAreaElement | null = null;
    if (q.type !== 'text') {
      const opts = el('div', 'mw-opts');
      for (const o of q.options) {
        const label = el('label', 'mw-opt');
        const input = document.createElement('input');
        input.type = q.type === 'multi' ? 'checkbox' : 'radio';
        if (q.type !== 'multi') {
          input.name = group;
          radios.push(input);
        }
        input.value = o.value;
        input.addEventListener('change', () => {
          if (q.type === 'multi') {
            a.values = [...opts.querySelectorAll<HTMLInputElement>('input:checked')].map((i) => i.value);
          } else if (input.checked) {
            a.values = [o.value];
            /* A single-choice question has one answer: picking an option drops a typed "other". */
            if (other) {
              other.value = '';
              a.other = '';
            }
          }
        });
        label.append(input, el('span', '', o.label));
        opts.appendChild(label);
      }
      box.appendChild(opts);
    }
    if (q.type === 'text' || q.allowOther) {
      const t = document.createElement('textarea');
      other = t;
      t.className = 'mw-text';
      t.rows = q.type === 'text' ? 2 : 1;
      t.maxLength = 500;
      t.placeholder = q.type === 'text' ? 'พิมพ์คำตอบ' : 'อื่นๆ (พิมพ์เอง)';
      t.addEventListener('input', () => {
        a.other = t.value;
        /* ...and typing an "other" answer to a single-choice question clears the radio. */
        if (q.type === 'choice' && t.value.trim()) {
          for (const r of radios) r.checked = false;
          a.values = [];
        }
      });
      box.appendChild(t);
    }
    w.appendChild(box);
  }
  const bar = el('div', 'mw-bar');
  bar.appendChild(
    button('ส่งคำตอบ', 'primary', () => {
      const missing = missingRequired(data, answers);
      if (missing.length) {
        status.textContent = `ยังไม่ได้ตอบ: ${missing.map((q) => q.text).join(' / ')}`;
        return;
      }
      if (ctx.send(formatAnswers(data, answers)) !== false) lockWidget(w);
    })
  );
  w.append(status, bar);
  return w;
}

function planWidget(data: PlanBlock, ctx: WidgetContext): HTMLElement {
  const w = el('div', 'mochi-widget mw-plan');
  w.appendChild(el('div', 'mw-title', data.title || 'แผนงาน'));
  if (data.summary) w.appendChild(el('div', 'mw-summary', data.summary));
  const steps = el('ol', 'mw-steps');
  for (const s of data.steps) steps.appendChild(el('li', '', s));
  w.appendChild(steps);
  if (data.docs.length) {
    const docs = el('div', 'mw-docs');
    docs.appendChild(el('div', 'mw-sub', 'เอกสารที่จะอัปเดต'));
    for (const d of data.docs) docs.appendChild(el('div', 'mw-doc', `${d.path}${d.change ? ` — ${d.change}` : ''}`));
    w.appendChild(docs);
  }
  if (data.risks.length) {
    const r = el('div', 'mw-risks');
    r.appendChild(el('div', 'mw-sub', 'ความเสี่ยง'));
    for (const x of data.risks) r.appendChild(el('div', 'mw-risk', x));
    w.appendChild(r);
  }
  const choices: Record<string, string[]> = {};
  for (const d of data.decisions) {
    const box = el('div', 'mw-q');
    box.appendChild(el('div', 'mw-q-text', d.text));
    const picked = (choices[d.id] = d.options.filter((o) => o.recommended).map((o) => o.value));
    if (d.type === 'choice' && !picked.length) picked.push(d.options[0].value);
    const opts = el('div', 'mw-opts');
    const name = `${d.id}-${Math.random().toString(36).slice(2, 7)}`;
    for (const o of d.options) {
      const label = el('label', 'mw-opt');
      const input = document.createElement('input');
      input.type = d.type === 'checkbox' ? 'checkbox' : 'radio';
      input.name = name;
      input.value = o.value;
      input.checked = picked.includes(o.value);
      input.addEventListener('change', () => {
        if (d.type === 'checkbox')
          choices[d.id] = [...opts.querySelectorAll<HTMLInputElement>('input:checked')].map((i) => i.value);
        else choices[d.id] = [o.value];
      });
      label.append(input, el('span', '', o.label));
      opts.appendChild(label);
    }
    box.appendChild(opts);
    w.appendChild(box);
  }
  const note = document.createElement('textarea');
  note.className = 'mw-text';
  note.rows = 1;
  note.maxLength = 800;
  note.placeholder = 'หมายเหตุหรือสิ่งที่อยากให้แก้ (ไม่บังคับ)';
  w.appendChild(note);
  const bar = el('div', 'mw-bar');
  bar.appendChild(
    button('อนุมัติแผน', 'primary', () => {
      const text = formatPlanDecision(data, { approved: true, choices, note: note.value });
      if ((ctx.sendApproved ? ctx.sendApproved('plan', text) : ctx.send(text)) !== false) lockWidget(w);
    })
  );
  bar.appendChild(
    button('ขอแก้แผน', '', () => {
      if (ctx.send(formatPlanDecision(data, { approved: false, choices, note: note.value })) !== false) lockWidget(w);
    })
  );
  w.appendChild(bar);
  return w;
}

function canvasWidget(data: CanvasBlock, ctx: WidgetContext): HTMLElement {
  const w = el('div', 'mochi-widget mw-canvas');
  w.appendChild(el('div', 'mw-title', data.title || 'Mock-up'));
  const tabs = el('div', 'mw-tabs');
  const frame = document.createElement('iframe');
  frame.className = 'mw-frame';
  frame.setAttribute('sandbox', ''); // no scripts, no forms, no same-origin
  frame.setAttribute('referrerpolicy', 'no-referrer');
  frame.setAttribute('loading', 'lazy');
  frame.title = 'Mock-up preview';
  const show = (i: number) => {
    frame.srcdoc = frameDocument(data.pages[i]?.html);
    [...tabs.children].forEach((c, j) => c.classList.toggle('on', j === i));
  };
  data.pages.forEach((p, i) => {
    const t = button(p.state ? `${p.name} · ${p.state}` : p.name, 'tab', () => show(i));
    t.disabled = false;
    tabs.appendChild(t);
  });
  const size = button('ขยาย', 'mini', (b) => {
    const big = frame.classList.toggle('big');
    b.textContent = big ? 'ย่อ' : 'ขยาย';
  });
  const head = el('div', 'mw-canvas-head');
  head.append(tabs, size);
  w.append(head, frame);
  show(0);

  const picked = new Set<string>();
  if (data.suggestions.length) {
    const sug = el('div', 'mw-q');
    sug.appendChild(el('div', 'mw-q-text', 'ฟีเจอร์ที่แนะนำเพิ่ม (ติ๊กอันที่อยากได้)'));
    const opts = el('div', 'mw-opts');
    for (const s of data.suggestions) {
      const label = el('label', 'mw-opt');
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.value = s.value;
      input.addEventListener('change', () => (input.checked ? picked.add(s.value) : picked.delete(s.value)));
      label.append(input, el('span', '', s.label));
      opts.appendChild(label);
    }
    sug.appendChild(opts);
    w.appendChild(sug);
  }
  const note = document.createElement('textarea');
  note.className = 'mw-text';
  note.rows = 1;
  note.maxLength = 800;
  note.placeholder = 'ขอแก้ตรงไหน (ไม่บังคับ)';
  w.appendChild(note);
  const bar = el('div', 'mw-bar');
  bar.appendChild(
    button('ใช้แบบนี้', 'primary', () => {
      const text = formatCanvasDecision(data, { approved: true, picked: [...picked], note: note.value });
      if ((ctx.sendApproved ? ctx.sendApproved('canvas', text) : ctx.send(text)) !== false) lockWidget(w);
    })
  );
  bar.appendChild(
    button('ขอแก้', '', () => {
      if (ctx.send(formatCanvasDecision(data, { approved: false, picked: [...picked], note: note.value })) !== false)
        lockWidget(w);
    })
  );
  w.appendChild(bar);
  return w;
}

export interface PermissionCardOption {
  value: string;
  label: string;
  recommended?: boolean;
}

export interface PermissionCardOptions {
  container: HTMLElement;
  title: string;
  question: string;
  detail?: string;
  options: PermissionCardOption[];
  submitLabel?: string;
  onDecide: (value: string) => void;
}

/* Renders a permission request directly in chat using the exact same mochi-ask card styling. */
export function appendChatPermissionCard(opts: PermissionCardOptions): HTMLElement {
  const bubble = el('div', 'bubble assistant has-tail');
  const body = el('div', 'bubble-body');
  const w = el('div', 'mochi-widget mw-ask');
  w.setAttribute('role', 'alertdialog');
  w.setAttribute('aria-label', opts.title);
  w.appendChild(el('div', 'mw-title', opts.title));

  const qBox = el('div', 'mw-q');
  qBox.appendChild(el('div', 'mw-q-text', opts.question));
  if (opts.detail) qBox.appendChild(el('div', 'insp-perm-url mono', opts.detail));

  const group = `perm-${Math.random().toString(36).slice(2, 8)}`;
  const optList = el('div', 'mw-opts');
  let selected = opts.options.find((o) => o.recommended)?.value || opts.options[0]?.value || '';

  for (const o of opts.options) {
    const label = el('label', 'mw-opt');
    const input = document.createElement('input');
    input.type = 'radio';
    input.name = group;
    input.value = o.value;
    input.checked = o.value === selected;
    input.addEventListener('change', () => {
      if (input.checked) selected = o.value;
    });
    label.append(input, el('span', '', o.label));
    optList.appendChild(label);
  }
  qBox.appendChild(optList);
  w.appendChild(qBox);

  const status = el('div', 'mw-status');
  const bar = el('div', 'mw-bar');
  bar.appendChild(
    button(opts.submitLabel || 'ยืนยัน', 'primary', () => {
      if (!selected) {
        status.textContent = 'กรุณาเลือกหนึ่งตัวเลือก';
        return;
      }
      const chosenLabel = opts.options.find((o) => o.value === selected)?.label || selected;
      status.textContent = `เลือกแล้ว: ${chosenLabel}`;
      lockWidget(w, chosenLabel);
      opts.onDecide(selected);
    })
  );
  w.append(status, bar);

  body.appendChild(w);
  bubble.appendChild(body);
  opts.container.querySelector('.empty-state')?.remove();
  opts.container.appendChild(bubble);
  opts.container.scrollTop = opts.container.scrollHeight;
  return bubble;
}

/* Replaces ```mochi-*``` code blocks inside `root` with widgets. A block that
   fails validation stays a normal code block with a short note. */
export function decorateMochiBlocks(root: ParentNode, ctx: WidgetContext): void {
  const isBlockType = (c: string): c is BlockType => (BLOCK_TYPES as string[]).includes(c);
  for (const code of root.querySelectorAll('pre > code.language-mochi-helpers')) {
    let parsed: ReturnType<typeof validateHelpers> | null = null;
    try {
      parsed = validateHelpers(JSON.parse(code.textContent || ''));
    } catch {}
    if (parsed?.ok) code.parentElement?.replaceWith(helperReport(parsed.value, ctx));
  }
  for (const code of root.querySelectorAll('pre > code.language-mochi-next')) {
    const next = parseNextBlock(code.textContent || '');
    if (next.length) code.parentElement?.replaceWith(nextSteps(next, ctx));
    else code.parentElement?.remove();
  }
  for (const code of root.querySelectorAll('pre > code')) {
    const type = [...code.classList].map((c) => c.replace(/^language-/, '')).find(isBlockType);
    const pre = code.parentElement;
    if (!type || !pre) continue;
    const body = code.textContent || '';
    let widget: HTMLElement | null = null;
    let error = '';
    if (type === 'mochi-ask') {
      const parsed = parseBlock(type, body);
      if (parsed.ok) widget = askWidget(parsed.value, ctx);
      else error = parsed.error;
    } else if (type === 'mochi-plan') {
      const parsed = parseBlock(type, body);
      if (parsed.ok) widget = planWidget(parsed.value, ctx);
      else error = parsed.error;
    } else {
      const parsed = parseBlock(type, body);
      if (parsed.ok) widget = canvasWidget(parsed.value, ctx);
      else error = parsed.error;
    }
    if (!widget) {
      pre.before(el('div', 'mw-error', `แสดง ${type} ไม่ได้: ${error}`));
      continue;
    }
    pre.replaceWith(widget);
  }
}
