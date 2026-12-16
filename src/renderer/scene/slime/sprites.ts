import * as THREE from 'three';
import { get2d } from './canvas';
import type { PixelSpriteDef, PixelSprite } from '../../types/scene.types';

/* Pixel-art particle sprites (same visual language as the UI). */
export const PIXEL_SPRITES: Record<string, PixelSpriteDef> = {
  sparkles: {
    fill: '#e6f7ff',
    outline: '#2d6fa8',
    rows: ['...#...', '...#...', '..###..', '#######', '..###..', '...#...', '...#...']
  },
  stars: {
    fill: '#f3c94b',
    outline: '#2b1d10',
    rows: [
      '....#....',
      '....#....',
      '...###...',
      '#########',
      '.#######.',
      '..#####..',
      '..##.##..',
      '.##...##.',
      '.#.....#.'
    ]
  },
  lightning: {
    fill: '#f6d24f',
    outline: '#2b1d10',
    rows: ['.....##', '....##.', '...##..', '..#####', '....##.', '...##..', '..##...', '.##....']
  },
  exclaim: {
    fill: '#f3c94b',
    outline: '#2b1d10',
    rows: ['.##.', '.##.', '.##.', '.##.', '.##.', '....', '.##.', '.##.']
  },
  question: {
    fill: '#cdd6ff',
    outline: '#26305f',
    rows: ['.###.', '#...#', '....#', '...#.', '..#..', '..#..', '.....', '..#..']
  },
  file: {
    fill: '#f2f4f8',
    outline: '#2d6fa8',
    rows: ['####..', '#####.', '######', '######', '######', '######', '######']
  },
  zzz: {
    fill: '#e6f7ff',
    outline: '#2d6fa8',
    rows: ['#####', '...#.', '..#..', '.#...', '#####']
  },
  bubbles: {
    fill: '#cfeeff',
    outline: null,
    rows: ['..##..', '.#..#.', '#....#', '#....#', '.#..#.', '..##..']
  },
  grass: {
    fill: '#8af07e',
    outline: '#2b7a40',
    rows: ['...#..', '.#.#..', '.####.', '..###.', '..##..']
  }
};

export function makePixelTexture(def: PixelSpriteDef): PixelSprite {
  const rows = def.rows;
  const w = rows[0].length;
  const h = rows.length;
  const pad = def.outline ? 1 : 0;
  const canvas = document.createElement('canvas');
  canvas.width = w + pad * 2;
  canvas.height = h + pad * 2;
  const ctx = get2d(canvas);

  const filled = (x: number, y: number) => y >= 0 && y < h && x >= 0 && x < w && rows[y][x] === '#';

  if (def.outline) {
    ctx.fillStyle = def.outline;
    for (let y = -1; y <= h; y++) {
      for (let x = -1; x <= w; x++) {
        if (filled(x, y)) continue;
        if (filled(x - 1, y) || filled(x + 1, y) || filled(x, y - 1) || filled(x, y + 1)) {
          ctx.fillRect(x + pad, y + pad, 1, 1);
        }
      }
    }
  }
  ctx.fillStyle = def.fill;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (filled(x, y)) ctx.fillRect(x + pad, y + pad, 1, 1);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  return { tex, aspect: canvas.width / canvas.height, pixels: canvas.height };
}

export function makeGlowTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = get2d(canvas);
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2 - 6);
  // Gaussian-like falloff (no visible edge) instead of a flat disc.
  g.addColorStop(0, 'rgba(255,226,150,0.85)');
  g.addColorStop(0.2, 'rgba(255,206,120,0.55)');
  g.addColorStop(0.45, 'rgba(255,186,90,0.22)');
  g.addColorStop(0.75, 'rgba(255,170,80,0.06)');
  g.addColorStop(1, 'rgba(255,170,80,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  // Faint radiating rays so the glow reads as energy rather than a blur.
  ctx.save();
  ctx.translate(size / 2, size / 2);
  for (let i = 0; i < 12; i++) {
    ctx.rotate((Math.PI * 2) / 12);
    const rg = ctx.createLinearGradient(0, 0, size / 2 - 8, 0);
    rg.addColorStop(0, 'rgba(255,230,170,0.16)');
    rg.addColorStop(1, 'rgba(255,230,170,0)');
    ctx.fillStyle = rg;
    ctx.beginPath();
    ctx.moveTo(0, -2.5);
    ctx.lineTo(size / 2 - 8, -0.6);
    ctx.lineTo(size / 2 - 8, 0.6);
    ctx.lineTo(0, 2.5);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
  return new THREE.CanvasTexture(canvas);
}
