/* Typed DOM lookups. A missing element is a broken page, so these throw instead of returning null. */
type ElementCtor<T extends Element> = abstract new () => T;

export function byId<T extends HTMLElement>(id: string, type: ElementCtor<T>): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing element #${id}`);
  if (!(el instanceof type)) throw new Error(`Element #${id} is not a ${type.name}`);
  return el;
}

/* A plain HTMLElement (divs, spans, ...). */
export const $ = (id: string): HTMLElement => byId(id, HTMLElement);

export function query<T extends Element>(root: ParentNode, selector: string, type: ElementCtor<T>): T {
  const el = root.querySelector(selector);
  if (!el) throw new Error(`Missing element ${selector}`);
  if (!(el instanceof type)) throw new Error(`Element ${selector} is not a ${type.name}`);
  return el;
}

export function queryOpt<T extends Element>(root: ParentNode, selector: string, type: ElementCtor<T>): T | null {
  const el = root.querySelector(selector);
  return el instanceof type ? el : null;
}

/* The element an event came from, when it is an element (not a text node or the document). */
export function targetElement(e: Event): Element | null {
  return e.target instanceof Element ? e.target : null;
}
