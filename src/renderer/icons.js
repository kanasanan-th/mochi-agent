// Tiny pixel-art icon set. Each icon is an 8x8 bitmap rendered as crisp SVG
// rects filled with currentColor, so icons follow the surrounding text colour.

const ICONS = {
  chat: [
    '########',
    '########',
    '##.##.##',
    '########',
    '########',
    '..###...',
    '..##....',
    '..#.....'
  ],
  jobs: [
    '....##..',
    '...##...',
    '..##....',
    '.######.',
    '...##...',
    '..##....',
    '.##.....',
    '.#......'
  ],
  history: [
    '.######.',
    '#......#',
    '#.####.#',
    '#......#',
    '#.####.#',
    '#......#',
    '#.##...#',
    '.######.'
  ],
  plus: [
    '...##...',
    '...##...',
    '...##...',
    '########',
    '########',
    '...##...',
    '...##...',
    '...##...'
  ],
  refresh: [
    '..####..',
    '.#....#.',
    '#....###',
    '#.....#.',
    '.#.....#',
    '..#....#',
    '.#....#.',
    '..####..'
  ],
  sound: [
    '...#....',
    '..##..#.',
    '.###...#',
    '####.#.#',
    '####.#.#',
    '.###...#',
    '..##..#.',
    '...#....'
  ],
  mute: [
    '...#....',
    '..##.#.#',
    '.###..#.',
    '####..#.',
    '####.#.#',
    '.###....',
    '..##....',
    '...#....'
  ],
  close: [
    '##....##',
    '###..###',
    '.######.',
    '..####..',
    '..####..',
    '.######.',
    '###..###',
    '##....##'
  ],
  stop: [
    '........',
    '.######.',
    '.######.',
    '.######.',
    '.######.',
    '.######.',
    '.######.',
    '........'
  ],
  send: [
    '....#...',
    '....##..',
    '#######.',
    '########',
    '#######.',
    '....##..',
    '....#...',
    '........'
  ],
  trash: [
    '..####..',
    '########',
    '.######.',
    '.#.##.#.',
    '.#.##.#.',
    '.#.##.#.',
    '.######.',
    '........'
  ],
  folder: [
    '###.....',
    '#######.',
    '########',
    '#......#',
    '#......#',
    '#......#',
    '########',
    '........'
  ],
  lock: [
    '..####..',
    '.#....#.',
    '.#....#.',
    '########',
    '########',
    '###..###',
    '########',
    '########'
  ],
  arrow: [
    '........',
    '........',
    '########',
    '.######.',
    '..####..',
    '...##...',
    '........',
    '........'
  ]
};

export function iconSvg(name, size = 14) {
  const rows = ICONS[name];
  if (!rows) return '';
  const h = rows.length;
  const w = rows[0].length;
  let rects = '';
  for (let y = 0; y < h; y++) {
    let x = 0;
    while (x < w) {
      if (rows[y][x] === '#') {
        let run = 1;
        while (x + run < w && rows[y][x + run] === '#') run++;
        rects += `<rect x="${x}" y="${y}" width="${run}" height="1"/>`;
        x += run;
      } else {
        x++;
      }
    }
  }
  return `<svg class="px-icon" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${size}" height="${size}" shape-rendering="crispEdges" fill="currentColor" aria-hidden="true">${rects}</svg>`;
}

// Replace <span data-icon="name"></span> placeholders with the SVG.
export function hydrateIcons(root = document) {
  root.querySelectorAll('[data-icon]').forEach((el) => {
    el.innerHTML = iconSvg(el.dataset.icon, Number(el.dataset.size) || 14);
  });
}
