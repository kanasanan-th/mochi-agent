import { state } from '../store/state';
import { els } from '../store/elements';
import { api } from '../libs/api';
import { findMentions } from '../../shared/mentions';
import { hasColour, tokenize, type CommandKind, type PathKind, type Segment } from '../logic/input-tokens';
import { BUILTIN_COMMANDS } from './slash-menu';

/* Colours "/command" and "@path" while the user types. A textarea cannot colour single words, so a second layer
   behind it shows the same text in colour and the real text turns transparent (its caret stays visible). The layer is
   only used when there is something to colour; ordinary text is never touched. The layer is built from text nodes
   only (textContent), so nothing typed can become markup. */

const RESOLVE_TTL_MS = 10_000;
const RESOLVE_DEBOUNCE_MS = 250;
const CACHE_MAX = 200;

interface Known {
  kind: PathKind;
  at: number;
}
const known = new Map<string, Known>();
let knownFor = '';
let resolveTimer: ReturnType<typeof setTimeout> | null = null;
let resolveSeq = 0;

const commandKinds = (): Map<string, CommandKind> => {
  const map = new Map<string, CommandKind>();
  for (const c of state.toolsData.skills) map.set(c.name, 'skill');
  for (const c of state.toolsData.commands) map.set(c.name, 'command');
  for (const c of BUILTIN_COMMANDS) map.set(c.name, 'built-in');
  return map;
};

const resolvedNow = (): Map<string, PathKind> => {
  const out = new Map<string, PathKind>();
  const now = Date.now();
  for (const [p, k] of known) if (now - k.at < RESOLVE_TTL_MS) out.set(p, k.kind);
  return out;
};

function renderSegments(segments: Segment[]): void {
  const layer = els.inputHighlight;
  layer.replaceChildren();
  for (const s of segments) {
    if (s.type === null) {
      layer.append(document.createTextNode(s.text));
    } else {
      const span = document.createElement('span');
      span.className = `tk tk-${s.type}`;
      span.textContent = s.text;
      layer.append(span);
    }
  }
  /* A final empty line is invisible in a block of text; a space keeps the two layers the same height. */
  if (els.chatInput.value.endsWith('\n')) layer.append(document.createTextNode(' '));
}

/* Redraws the colours from the current text. Cheap; called on every change of the box. */
export function syncHighlight(): void {
  const text = els.chatInput.value;
  const segments = tokenize(text, { commands: commandKinds(), resolved: resolvedNow() });
  const on = hasColour(segments);
  els.chatInput.classList.toggle('hl-on', on);
  /* a scrollbar on the box narrows its text: give the layer the same width so lines wrap in the same places */
  els.inputHighlight.style.paddingRight = `${els.chatInput.offsetWidth - els.chatInput.clientWidth}px`;
  els.inputHighlight.classList.toggle('hidden', !on);
  if (on) {
    renderSegments(segments);
    els.inputHighlight.scrollTop = els.chatInput.scrollTop;
  }
  scheduleResolve(text);
}

/* After a short pause, ask the main process what each @path is, so files, folders and missing paths get their colour. */
function scheduleResolve(text: string): void {
  if (resolveTimer) clearTimeout(resolveTimer);
  const paths = [...new Set(findMentions(text).map((m) => m.path))];
  if (!paths.length) return;
  resolveTimer = setTimeout(async () => {
    const projectPath = state.settings.project_path;
    if (!projectPath) return;
    const scopePath = state.settings.scope_path || '';
    const key = `${projectPath}|${scopePath}`;
    if (key !== knownFor) {
      known.clear();
      knownFor = key;
    }
    const now = Date.now();
    const todo = paths.filter((p) => !known.has(p) || now - (known.get(p)?.at ?? 0) >= RESOLVE_TTL_MS);
    if (!todo.length) return;
    const seq = ++resolveSeq;
    try {
      const res = await api.resolvePaths({ projectPath, scopePath, paths: todo });
      if (seq !== resolveSeq || key !== knownFor) return;
      for (const r of res.items) known.set(r.path, { kind: r.kind, at: Date.now() });
      while (known.size > CACHE_MAX) known.delete(known.keys().next().value as string);
      syncHighlight();
    } catch {
      /* the colours stay as they are; a failed check is not worth interrupting typing for */
    }
  }, RESOLVE_DEBOUNCE_MS);
}

export function bindInputHighlight(): void {
  const box = els.chatInput;
  box.addEventListener('input', syncHighlight);
  box.addEventListener('scroll', () => {
    els.inputHighlight.scrollTop = box.scrollTop;
  });
  /* Other code sets the text directly (a retry, a draft, a picked command): catch those too. */
  const desc = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value');
  if (desc?.get && desc.set) {
    const { get, set } = desc;
    Object.defineProperty(box, 'value', {
      configurable: true,
      get() {
        return get.call(this) as string;
      },
      set(v: string) {
        set.call(this, v);
        syncHighlight();
      }
    });
  }
  syncHighlight();
}
