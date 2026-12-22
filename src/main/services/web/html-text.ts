/* Turns the HTML of a page into plain readable text for an agent: the title, headings, paragraphs, list items and code
   as lines, plus the page's links. Scripts, styles, forms, navigation and the like are dropped. One pass over the
   markup with no DOM, so a 2 MB page takes milliseconds. The text is data from the web: nothing in it is run. */

export interface ReadablePage {
  title: string;
  description: string;
  text: string;
  links: Array<{ text: string; url: string }>;
}

const SKIP = new Set([
  'script',
  'style',
  'noscript',
  'svg',
  'canvas',
  'template',
  'iframe',
  'object',
  'embed',
  'nav',
  'footer',
  'aside',
  'form',
  'select',
  'button',
  'head'
]);
const BLOCK = new Set([
  'p',
  'div',
  'section',
  'article',
  'main',
  'header',
  'ul',
  'ol',
  'li',
  'tr',
  'table',
  'blockquote',
  'pre',
  'br',
  'hr',
  'dt',
  'dd',
  'dl',
  'figure',
  'figcaption',
  'details',
  'summary',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6'
]);
const VOID = new Set([
  'br',
  'hr',
  'img',
  'meta',
  'link',
  'input',
  'source',
  'area',
  'base',
  'col',
  'embed',
  'param',
  'track',
  'wbr'
]);
const NAMED: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  copy: '©',
  reg: '®',
  hellip: '…',
  mdash: '—',
  ndash: '–',
  laquo: '«',
  raquo: '»',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
  bull: '•',
  middot: '·',
  trade: '™'
};

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, body: string) => {
    if (body[0] === '#') {
      const code = body[1].toLowerCase() === 'x' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      try {
        return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
      } catch {
        return '';
      }
    }
    return NAMED[body.toLowerCase()] ?? m;
  });
}

function attr(attrs: string, name: string): string {
  const m = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(attrs);
  return m ? decodeEntities(m[1] ?? m[2] ?? m[3] ?? '') : '';
}

const MAX_LINKS = 60;

export function extractReadable(html: string, baseUrl: string): ReadablePage {
  let title = '';
  let description = '';
  const out: string[] = [];
  const links: Array<{ text: string; url: string }> = [];
  const seen = new Set<string>();
  const skipStack: string[] = [];
  let inPre = 0;
  let inTitle = false;
  let titleBuf = '';
  let link: { url: string; text: string } | null = null;
  let headingPrefix = '';

  const newline = (): void => {
    if (out.length && out[out.length - 1] !== '\n') out.push('\n');
  };
  const push = (s: string): void => {
    if (!s) return;
    if (headingPrefix && /\S/.test(s)) {
      out.push(headingPrefix);
      headingPrefix = '';
    }
    out.push(s);
  };

  const re =
    /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<![^>]*>|<\?[^>]*>|<(\/?)([a-zA-Z][\w:-]*)((?:"[^"]*"|'[^']*'|[^>"'])*)>|[^<]+|</g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    const tok = m[0];
    if (tok.startsWith('<!') || tok.startsWith('<?')) continue;
    if (m[2] === undefined) {
      /* text */
      if (skipStack.length) continue;
      if (inTitle) {
        titleBuf += tok;
        continue;
      }
      const text = decodeEntities(tok);
      const piece = inPre ? text : text.replace(/\s+/g, ' ');
      if (link) link.text += piece;
      if (
        !inPre &&
        !/\S/.test(piece) &&
        (!out.length || out[out.length - 1] === '\n' || out[out.length - 1].endsWith(' '))
      )
        continue;
      push(piece);
      continue;
    }
    const closing = m[1] === '/';
    const name = m[2].toLowerCase();
    const attrs = m[3] ?? '';
    const selfClosing = attrs.trimEnd().endsWith('/') || VOID.has(name);

    if (skipStack.length) {
      if (closing && name === skipStack[skipStack.length - 1]) skipStack.pop();
      else if (!closing && !selfClosing && name === skipStack[skipStack.length - 1]) skipStack.push(name);
      continue;
    }
    if (!closing && SKIP.has(name) && name !== 'head') {
      if (!selfClosing) skipStack.push(name);
      continue;
    }
    if (name === 'head') continue; // its children (title, meta) are read below; the tag itself carries no text
    if (name === 'title') {
      if (closing) {
        inTitle = false;
        if (!title) title = decodeEntities(titleBuf).replace(/\s+/g, ' ').trim();
      } else {
        inTitle = true;
        titleBuf = '';
      }
      continue;
    }
    if (name === 'meta' && !closing) {
      const key = (attr(attrs, 'name') || attr(attrs, 'property')).toLowerCase();
      if (!description && (key === 'description' || key === 'og:description'))
        description = attr(attrs, 'content').replace(/\s+/g, ' ').trim();
      continue;
    }
    if (name === 'pre') {
      inPre += closing ? -1 : 1;
      if (inPre < 0) inPre = 0;
    }
    if (name === 'a') {
      if (closing) {
        if (link) {
          const text = link.text.replace(/\s+/g, ' ').trim();
          if (link.url && !seen.has(link.url) && links.length < MAX_LINKS) {
            seen.add(link.url);
            links.push({ text: text.slice(0, 120), url: link.url });
          }
        }
        link = null;
      } else {
        const href = attr(attrs, 'href');
        let url = '';
        try {
          url =
            href && !/^(javascript|mailto|tel|data):/i.test(href) && !href.startsWith('#')
              ? new URL(href, baseUrl).toString()
              : '';
        } catch {
          url = '';
        }
        link = { url, text: '' };
      }
      continue;
    }
    if (BLOCK.has(name)) {
      newline();
      if (!closing) {
        if (/^h[1-6]$/.test(name)) headingPrefix = `${'#'.repeat(Number(name[1]))} `;
        else if (name === 'li') push('- ');
      } else if (/^h[1-6]$/.test(name)) headingPrefix = '';
    }
  }

  const text = out
    .join('')
    .split('\n')
    .map((l) => (inPreLine(l) ? l : l.replace(/[ \t]+/g, ' ').trim()))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return { title, description, text, links };
}

/* Indented lines (code) keep their spacing. */
const inPreLine = (l: string): boolean => /^( {2,}|\t)\S/.test(l) && !/^- /.test(l.trim());
