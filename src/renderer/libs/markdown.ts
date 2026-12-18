import { marked } from 'marked';
import DOMPurify from 'dompurify';

marked.setOptions({ gfm: true, breaks: true });

/*
 * Validates an anchor href from model-generated Markdown/HTML:
 * - Allows http:, https:, mailto:, local file:/// URLs, and safe relative file paths.
 * - Rejects javascript:, vbscript:, data:, blob:, protocol-relative // URLs, remote file://host, and control chars.
 */
export function isSafeHref(raw: unknown): boolean {
  if (typeof raw !== 'string') return false;
  const href = raw.trim();
  if (!href || href.length > 2000) return false;
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(href)) return false;
  if (href.startsWith('//')) return false;
  if (/^(?:https?:|mailto:)/i.test(href)) return true;
  if (/^file:\/\/\//i.test(href)) return true;
  /* Allow single-letter Windows drive paths (e.g. C:/proj/file.ts) while blocking all other schemes (javascript:, data:). */
  if (/^[a-zA-Z]:[\\/]/.test(href)) return true;
  if (/^[a-z][a-z0-9+.-]*:/i.test(href)) return false;
  return true;
}

/* Replies come from a model, so everything is sanitised with an explicit allow-list before it reaches the DOM.
   Dangerous tags (script, iframe, form, object, embed, style, svg, img) and event handlers are strictly stripped. */
const PURIFY = {
  ALLOWED_TAGS: [
    'p',
    'br',
    'hr',
    'strong',
    'b',
    'em',
    'i',
    'u',
    'del',
    's',
    'small',
    'sub',
    'sup',
    'mark',
    'kbd',
    'abbr',
    'code',
    'pre',
    'blockquote',
    'ul',
    'ol',
    'li',
    'dl',
    'dt',
    'dd',
    'h1',
    'h2',
    'h3',
    'h4',
    'h5',
    'h6',
    'a',
    'table',
    'caption',
    'colgroup',
    'col',
    'thead',
    'tbody',
    'tr',
    'th',
    'td',
    'details',
    'summary',
    'figure',
    'figcaption',
    'div',
    'section',
    'article',
    'header',
    'footer',
    'nav',
    'aside',
    'input',
    'span'
  ],
  FORBID_TAGS: [
    'script',
    'style',
    'iframe',
    'object',
    'embed',
    'applet',
    'form',
    'textarea',
    'select',
    'button',
    'link',
    'meta',
    'base',
    'svg',
    'math',
    'img'
  ],
  ALLOWED_ATTR: [
    'href',
    'title',
    'type',
    'checked',
    'disabled',
    'class',
    'start',
    'align',
    'open',
    'colspan',
    'rowspan'
  ],
  FORBID_ATTR: ['style', 'srcdoc'],
  /* Allow http(s), mailto, local file:///, Windows drive paths, and relative project paths (double-checked by isSafeHref). */
  ALLOWED_URI_REGEXP: /^(?:(?:https?|mailto):|file:\/\/\/|[a-zA-Z]:[\\/]|(?![a-z][a-z0-9+.-]*:|\/\/)[^"'<>]+)$/i
};

if (typeof DOMPurify.addHook === 'function') {
  DOMPurify.addHook('afterSanitizeAttributes', (node) => {
    if (node.tagName === 'A') {
      const href = node.getAttribute('href');
      if (href && isSafeHref(href)) {
        node.setAttribute('rel', 'noopener noreferrer');
        node.setAttribute('title', href);
      } else {
        node.removeAttribute('href');
      }
    }
    // Inputs only come from GFM task lists: always a read-only checkbox.
    if (node.tagName === 'INPUT') {
      node.setAttribute('type', 'checkbox');
      node.setAttribute('disabled', '');
    }
  });
}

export function renderMarkdown(text: unknown): string {
  const html = marked.parse(String(text ?? ''), { async: false });
  return DOMPurify.sanitize(html, PURIFY);
}

// Adds a copy button to every fenced code block inside `root`.
export function decorateCodeBlocks(root: ParentNode): void {
  for (const pre of root.querySelectorAll<HTMLElement>('pre')) {
    if (pre.querySelector('.code-copy')) continue;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'code-copy';
    btn.textContent = 'Copy';
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const code = pre.querySelector<HTMLElement>('code')?.innerText ?? pre.innerText;
      try {
        await navigator.clipboard.writeText(code);
        btn.textContent = 'Copied';
      } catch {
        btn.textContent = 'Failed';
      }
      setTimeout(() => {
        btn.textContent = 'Copy';
      }, 1400);
    });
    pre.appendChild(btn);
  }
}
