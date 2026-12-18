/* Small stroke icon set (16x16 grid). Icons use currentColor, so they follow
   the surrounding text colour. */

/* Icons come in three sizes: small (inside text and menus), medium (buttons) and large (headers). Any other size asked
   for is moved to the nearest of them, so icons placed side by side never differ by a pixel. */
export const ICON_SIZES = [12, 14, 16] as const;
export const snapIconSize = (size: number): number => {
  if (!Number.isFinite(size) || size <= 0) return 16;
  return ICON_SIZES.reduce(
    (best, s) =>
      Math.abs(s - size) < Math.abs(best - size) || (Math.abs(s - size) === Math.abs(best - size) && s > best)
        ? s
        : best,
    16
  );
};

/* The drawing is on a 16 grid; a smaller icon scales it down, which would make its line thinner. The line is widened
   so every size is drawn with about the same 1.4px stroke on screen. */
export const strokeFor = (size: number): number => Math.round(((1.4 * 16) / size) * 100) / 100;
const strokeAttrs = (size: number): string =>
  `fill="none" stroke="currentColor" stroke-width="${strokeFor(size)}" stroke-linecap="round" stroke-linejoin="round"`;

const ICONS: Record<string, string> = {
  chat: `<path d="M3 4.5A1.5 1.5 0 014.5 3h7A1.5 1.5 0 0113 4.5v5A1.5 1.5 0 0111.5 11H8l-3 2.5V11h-.5A1.5 1.5 0 013 9.5z"/>`,
  jobs: `<path d="M9 2L4 9h4l-1 5 5-7H8z"/>`,
  history: `<path d="M2.5 8a5.5 5.5 0 105.5-5.5A5.6 5.6 0 003.6 4.8M2.5 2.5v2.5H5M8 5v3l2 1.5"/>`,
  plus: `<path d="M8 3v10M3 8h10"/>`,
  refresh: `<path d="M13 8a5 5 0 10-1.6 3.7M13 3v3.5H9.5"/>`,
  sound: `<path d="M2.5 6h2.5L8.5 3v10L5 10H2.5zM11 5.5c1 1.4 1 3.6 0 5"/>`,
  mute: `<path d="M2.5 6h2.5L8.5 3v10L5 10H2.5zM11 6l3 4M14 6l-3 4"/>`,
  close: `<path d="M4 4l8 8M12 4l-8 8"/>`,
  minimise: `<path d="M4 8h8"/>`,
  stop: `<rect x="4.5" y="4.5" width="7" height="7" rx="1.2" fill="currentColor" stroke="none"/>`,
  send: `<path d="M8 13V3M4 7l4-4 4 4"/>`,
  trash: `<path d="M3 4.5h10M6 4.5V3h4v1.5M4.5 4.5l.6 8h5.8l.6-8"/>`,
  branch: `<circle cx="4.5" cy="3.5" r="1.5"/><circle cx="4.5" cy="12.5" r="1.5"/><circle cx="11.5" cy="5.5" r="1.5"/><path d="M4.5 5v6M11.5 7c0 2-2 2.5-7 3.2"/>`,
  settings: `<path d="M2.5 4.5h6M11.5 4.5h2M2.5 11.5h2M7.5 11.5h6"/><circle cx="10" cy="4.5" r="1.5"/><circle cx="6" cy="11.5" r="1.5"/>`,
  folder: `<path d="M2 4.5h4l1.2 1.3H14V12H2z"/>`,
  lock: `<rect x="3.5" y="7" width="9" height="6" rx="1.4"/><path d="M5.5 7V5.5a2.5 2.5 0 015 0V7"/>`,
  arrow: `<path d="M4 6l4 4 4-4"/>`,
  back: `<path d="M10 3L5 8l5 5"/>`,
  clip: `<path d="M10.5 5L5.8 9.7a1.6 1.6 0 002.3 2.3l5-5a3 3 0 00-4.3-4.3L3.7 7.6a4.4 4.4 0 006.2 6.2L13 10.7"/>`,
  slash: `<rect x="2.5" y="2.5" width="11" height="11" rx="2.5"/><path d="M9.8 5L6.2 11"/>`,
  tools: `<path d="M8 2l1.1 3L12 6.1 9.1 7.2 8 10.2 6.9 7.2 4 6.1 6.9 5zM12.5 10.5l.5 1.4 1.4.5-1.4.5-.5 1.4-.5-1.4-1.4-.5 1.4-.5z"/>`,
  shield: `<path d="M8 2l5 2v4c0 3-2.2 5-5 6-2.8-1-5-3-5-6V4z"/>`,
  edit: `<path d="M3 13l1.2-3.6L10.5 3.2l2.3 2.3-6.3 6.3z"/>`,
  eye: `<path d="M1.5 8S4 3.5 8 3.5 14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8z"/><circle cx="8" cy="8" r="2"/>`,
  check: `<path d="M3.5 8.5l3 3 6-7"/>`,
  expand: `<path d="M5 6l3-3 3 3M5 10l3 3 3-3"/>`,
  collapse: `<path d="M5 3l3 3 3-3M5 13l3-3 3 3"/>`,
  fullscreen: `<path d="M3 6V3h3M10 3h3v3M13 10v3h-3M6 13H3v-3"/>`,
  unfullscreen: `<path d="M6 3v3H3M13 6h-3V3M10 13v-3h3M3 10h3v3"/>`,
  menu: `<path d="M2.5 4.5h11M2.5 8h11M2.5 11.5h11"/>`,
  pin: `<path d="M9.5 2.5l4 4-3 3v2.5l-2-2-4 3 3-4-2-2H8z"/>`,
  trophy: `<path d="M5 3h6v4a3 3 0 01-6 0V3zM5 4.5H3a1.5 1.5 0 001.5 2.5H5M11 4.5h2A1.5 1.5 0 0111.5 7H11M8 10v3M5.5 13h5"/>`,
  context: `<rect x="2.5" y="2.5" width="11" height="11" rx="1.5"/><path d="M2.5 6.5h11M6.5 6.5v7"/>`,
  terminal: `<rect x="2" y="3" width="12" height="10" rx="1.5"/><path d="M4.8 6.5L7 8.3 4.8 10M8.2 10h3"/>`,
  diff: `<path d="M4.5 3.5v4M2.5 5.5h4M2.5 11.5h4M9.5 4h4M9.5 8h4M9.5 12h4"/>`,
  env: `<circle cx="5" cy="5" r="2"/><circle cx="11" cy="11" r="2"/><path d="M7 5h4a1 1 0 011 1v3M9 11H5a1 1 0 01-1-1V7"/>`,
  search: `<circle cx="7" cy="7" r="4.5"/><path d="M10.5 10.5L14 14"/>`,
  file: `<path d="M4 2h5l3 3v9H4zM9 2v3h3"/>`,
  copy: `<rect x="5.5" y="5.5" width="8" height="8" rx="1.5"/><path d="M3.5 10.5H3a1.5 1.5 0 01-1.5-1.5V3A1.5 1.5 0 013 1.5h6A1.5 1.5 0 0110.5 3v.5"/>`,
  retry: `<path d="M2.5 8a5.5 5.5 0 101.6-3.9L2.5 5.5M2.5 2.5v3h3"/>`,
  timer: `<circle cx="8" cy="9" r="5"/><path d="M8 6.5V9l1.8 1.2M6.2 2.2h3.6"/>`,
  globe: `<circle cx="8" cy="8" r="5.5"/><path d="M2.5 8h11M8 2.5c1.8 1.6 1.8 9.4 0 11M8 2.5c-1.8 1.6-1.8 9.4 0 11"/>`,
  flask: `<path d="M6 2.5h4M6.8 2.5v3.6L3.6 11.8A1.2 1.2 0 004.7 13.5h6.6a1.2 1.2 0 001.1-1.7L9.2 6.1V2.5M5 9.5h6"/>`,
  play: `<path d="M5 3.5l7.5 4.5L5 12.5z"/>`,
  pause: `<path d="M5.5 3.5v9M10.5 3.5v9"/>`,
  video: `<rect x="2" y="4" width="8.5" height="8" rx="1.4"/><path d="M10.5 6.8L14 4.8v6.4l-3.5-2z"/>`,
  external: `<path d="M9.5 2.5h4v4M13.5 2.5L7.5 8.5M12 9v3.5A1 1 0 0111 13.5H3.5a1 1 0 01-1-1V5a1 1 0 011-1H7"/>`,
  alert: `<path d="M8 2.5L14 13H2zM8 6.5v3M8 11.2h.01"/>`,
  download: `<path d="M8 2.5v7.5M5 7.5L8 10.5l3-3M3 13h10"/>`,
  forward: `<path d="M6 3l5 5-5 5"/>`
};

export function iconSvg(name: string, size = 16): string {
  const body = ICONS[name];
  if (!body) return '';
  const snapped = snapIconSize(size);
  const filled = body.includes('fill="currentColor"');
  return (
    `<svg class="icon" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" width="${snapped}" height="${snapped}" ` +
    `${filled ? '' : strokeAttrs(snapped)} aria-hidden="true">${body}</svg>`
  );
}

// Replace <span data-icon="name"></span> placeholders with the SVG.
export function hydrateIcons(root: ParentNode = document): void {
  root.querySelectorAll<HTMLElement>('[data-icon]').forEach((el) => {
    el.innerHTML = iconSvg(el.dataset.icon ?? '', Number(el.dataset.size) || 16);
  });
}
