import { marked } from 'marked';
import DOMPurify from 'dompurify';

marked.setOptions({ gfm: true, breaks: true });

/* Replies come from a model, so everything is sanitised before it reaches the
   DOM. Images are dropped: they would fetch remote URLs from inside the app. */
const PURIFY = {
  ALLOWED_TAGS: [
    'p',
    'br',
    'hr',
    'strong',
    'em',
    'del',
    's',
    'code',
    'pre',
    'blockquote',
    'ul',
    'ol',
    'li',
    'h1',
    'h2',
    'h3',
    'h4',
    'h5',
    'h6',
    'a',
    'table',
    'thead',
    'tbody',
    'tr',
    'th',
    'td',
    'input',
    'span'
  ],
  ALLOWED_ATTR: ['href', 'title', 'type', 'checked', 'disabled', 'class', 'start', 'align'],
  ALLOWED_URI_REGEXP: /^(?:https?:|mailto:)/i
};

DOMPurify.addHook('afterSanitizeAttributes', (node) => {
  if (node.tagName === 'A') {
    node.setAttribute('rel', 'noopener noreferrer');
    const href = node.getAttribute('href');
    if (href) node.setAttribute('title', href);
  }
  // Inputs only come from GFM task lists: always a read-only checkbox.
  if (node.tagName === 'INPUT') {
    node.setAttribute('type', 'checkbox');
    node.setAttribute('disabled', '');
  }
});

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
