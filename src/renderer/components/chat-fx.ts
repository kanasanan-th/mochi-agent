import type { ChatEffect } from '../../shared/prefs';
import { els } from '../store/elements';

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  life: number;
  maxLife: number;
  color: string;
}

interface FxHost {
  id: string;
  form: HTMLFormElement;
  input: HTMLTextAreaElement;
  crest: SVGSVGElement;
  corners: SVGSVGElement;
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D | null;
  particles: Particle[];
  width: number;
  height: number;
}

type ActiveEffect = Exclude<ChatEffect, 'none'>;

const SVG_NS = 'http://www.w3.org/2000/svg';
const TOP_OVERHANG = 28;

const THEME_CONFIG: Record<
  ActiveEffect,
  {
    crest: (gradId: string) => string;
    corners: string;
    colors: readonly string[];
    shape: 'diamond' | 'ember' | 'bubble';
  }
> = {
  arcane: {
    crest: (g) =>
      `<defs><linearGradient id="${g}" x1="0" y1="0" x2="1" y2="0">` +
      '<stop offset="0%" stop-color="#6cc4ff" stop-opacity="0.14"/>' +
      '<stop offset="30%" stop-color="#89d4ff" stop-opacity="0.72"/>' +
      '<stop offset="68%" stop-color="#a894ff" stop-opacity="0.72"/>' +
      '<stop offset="100%" stop-color="#6cc4ff" stop-opacity="0.14"/>' +
      '</linearGradient></defs>' +
      `<path d="M0,12 Q35,5 70,8 T140,7 T210,5 T280,8 T350,5 T420,8 T490,6 L520,12 L520,14 L0,14 Z" fill="url(#${g})"/>` +
      '<path d="M8,11 Q70,4 140,7 T280,7 T420,6 T512,11" fill="none" stroke="#c8ecff" stroke-opacity="0.6" stroke-width="1.1"/>',
    corners:
      '<g stroke="currentColor" stroke-width="1" fill="none" opacity="0.5">' +
      '<path d="M12,24 L12,12 L24,12"/><circle cx="17" cy="17" r="2"/>' +
      '<path d="M548,24 L548,12 L536,12"/><circle cx="543" cy="17" r="2"/>' +
      '<path d="M548,72 L548,84 L536,84"/>' +
      '</g>',
    colors: ['#8ad8ff', '#b9a8ff', '#dff5ff'],
    shape: 'diamond'
  },
  ember: {
    crest: (g) =>
      `<defs><linearGradient id="${g}" x1="0" y1="0" x2="1" y2="0">` +
      '<stop offset="0%" stop-color="#f29b4b" stop-opacity="0.1"/>' +
      '<stop offset="28%" stop-color="#ffbe6b" stop-opacity="0.65"/>' +
      '<stop offset="58%" stop-color="#ff8547" stop-opacity="0.72"/>' +
      '<stop offset="86%" stop-color="#ffd27d" stop-opacity="0.55"/>' +
      '<stop offset="100%" stop-color="#f29b4b" stop-opacity="0.1"/>' +
      '</linearGradient></defs>' +
      `<path d="M0,12 C40,7 70,10 110,6 C155,3 190,10 245,5 C295,2 340,9 395,6 C445,4 480,9 520,12 L520,14 L0,14 Z" fill="url(#${g})"/>`,
    corners:
      '<g stroke="currentColor" stroke-width="1.2" fill="none" opacity="0.55">' +
      '<path d="M10,22 L10,10 L22,10 M14,14 L19,14"/>' +
      '<path d="M550,22 L550,10 L538,10 M546,14 L541,14"/>' +
      '<path d="M10,74 L10,86 L22,86"/><path d="M550,74 L550,86 L538,86"/>' +
      '</g>',
    colors: ['#ffd07a', '#ff944d', '#ff6b4a'],
    shape: 'ember'
  },
  slime: {
    crest: (g) =>
      `<defs><linearGradient id="${g}" x1="0" y1="0" x2="1" y2="0">` +
      '<stop offset="0%" stop-color="#7be8c6" stop-opacity="0.22"/>' +
      '<stop offset="30%" stop-color="#8ce8d8" stop-opacity="0.72"/>' +
      '<stop offset="70%" stop-color="#88d4ff" stop-opacity="0.72"/>' +
      '<stop offset="100%" stop-color="#7be8c6" stop-opacity="0.22"/>' +
      '</linearGradient></defs>' +
      `<path d="M0,12 Q24,3 48,9 Q76,2 108,8 Q142,3 176,9 Q214,2 252,8 Q290,3 328,9 Q368,2 406,8 Q444,3 480,9 Q502,5 520,12 L520,14 L0,14 Z" fill="url(#${g})"/>` +
      '<path d="M16,9 Q48,5 76,7 M154,7 Q184,4 214,6 M340,7 Q376,3 410,7" fill="none" stroke="#e4fff8" stroke-opacity="0.75" stroke-width="1.3" stroke-linecap="round"/>',
    corners:
      '<g stroke="currentColor" stroke-width="1.1" fill="none" opacity="0.52">' +
      '<circle cx="534" cy="22" r="5"/><circle cx="544" cy="31" r="2.6"/><circle cx="523" cy="15" r="2"/>' +
      '<circle cx="22" cy="78" r="4"/><circle cx="32" cy="84" r="2"/>' +
      '</g>',
    colors: ['#8ef2d4', '#8ad6ff', '#d8fff4'],
    shape: 'bubble'
  }
};

const hosts: FxHost[] = [];
let currentEffect: ChatEffect = 'none';
let reduceMotion = false;
let casting = false;
let rafId: number | null = null;
let tick = 0;

const systemReduced = (): boolean =>
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

const isAnimating = (): boolean => currentEffect !== 'none' && !reduceMotion && !systemReduced();

function makeSvg(cls: string, viewBox: string): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', cls);
  svg.setAttribute('viewBox', viewBox);
  svg.setAttribute('preserveAspectRatio', 'none');
  svg.setAttribute('aria-hidden', 'true');
  return svg;
}

function resizeHost(host: FxHost): void {
  const w = host.form.clientWidth;
  const h = host.form.clientHeight + TOP_OVERHANG;
  if (w <= 0 || h <= 0) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  host.width = w;
  host.height = h;
  host.canvas.width = Math.floor(w * dpr);
  host.canvas.height = Math.floor(h * dpr);
  host.ctx?.setTransform(dpr, 0, 0, dpr, 0, 0);
}

function isHostVisible(host: FxHost): boolean {
  return host.form.offsetWidth > 0 && host.form.offsetHeight > 0 && !host.form.closest('.hidden');
}

function spawnParticle(host: FxHost, burst = false): void {
  if (currentEffect === 'none' || !isHostVisible(host)) return;
  if (host.width <= 36) resizeHost(host);
  if (host.width <= 36) return;
  const cfg = THEME_CONFIG[currentEffect];
  const color = cfg.colors[Math.floor(Math.random() * cfg.colors.length)];
  host.particles.push({
    x: 16 + Math.random() * (host.width - 32),
    y: TOP_OVERHANG + (burst ? Math.random() * 6 : 0),
    vx: (Math.random() - 0.5) * (burst ? 1.05 : 0.32),
    vy: -(burst ? 0.85 + Math.random() * 1.0 : 0.24 + Math.random() * 0.42),
    size: burst ? 2.1 + Math.random() * 2.2 : 1.4 + Math.random() * 2.0,
    life: 0,
    maxLife: burst ? 34 + Math.random() * 20 : 62 + Math.random() * 50,
    color
  });
}

function clearHost(host: FxHost): void {
  host.particles.length = 0;
  host.ctx?.clearRect(0, 0, host.width, host.height);
}

function stopLoop(): void {
  if (rafId !== null) {
    cancelAnimationFrame(rafId);
    rafId = null;
  }
  for (const h of hosts) clearHost(h);
}

function frame(): void {
  if (!isAnimating() || currentEffect === 'none') {
    stopLoop();
    return;
  }
  tick++;
  const cfg = THEME_CONFIG[currentEffect];
  const rate = casting ? 5 : 13;
  const maxParticles = casting ? 28 : 14;

  for (const host of hosts) {
    const ctx = host.ctx;
    if (!ctx || !isHostVisible(host)) {
      if (host.particles.length) clearHost(host);
      continue;
    }
    if (host.width !== host.form.clientWidth || host.height !== host.form.clientHeight + TOP_OVERHANG) {
      resizeHost(host);
    }
    ctx.clearRect(0, 0, host.width, host.height);

    if (tick % rate === 0 && host.particles.length < maxParticles) spawnParticle(host, false);

    for (let i = host.particles.length - 1; i >= 0; i--) {
      const p = host.particles[i];
      p.life++;
      p.x += p.vx + Math.sin(p.life * 0.08) * 0.14;
      p.y += p.vy;
      if (p.life >= p.maxLife || p.y < 2) {
        host.particles.splice(i, 1);
        continue;
      }
      const alpha = Math.sin((p.life / p.maxLife) * Math.PI) * (casting ? 0.88 : 0.68);
      ctx.save();
      ctx.globalAlpha = Math.max(0, alpha);
      if (cfg.shape === 'diamond') {
        ctx.fillStyle = p.color;
        ctx.translate(p.x, p.y);
        ctx.rotate(Math.PI / 4);
        ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size);
      } else if (cfg.shape === 'bubble') {
        ctx.strokeStyle = p.color;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.stroke();
      } else {
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * 0.85, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  rafId = requestAnimationFrame(frame);
}

function syncLoop(): void {
  if (isAnimating()) {
    if (rafId === null) rafId = requestAnimationFrame(frame);
  } else {
    stopLoop();
  }
}

function attachHost(form: HTMLFormElement, input: HTMLTextAreaElement): void {
  form.classList.add('fx-host');
  const crest = makeSvg('fx-crest', '0 0 520 14');
  const inner = document.createElement('div');
  inner.className = 'fx-inner';
  inner.setAttribute('aria-hidden', 'true');
  const glow = document.createElement('div');
  glow.className = 'fx-glow';
  const corners = makeSvg('fx-corners', '0 0 560 96');
  inner.append(glow, corners);

  const canvas = document.createElement('canvas');
  canvas.className = 'fx-canvas';
  canvas.setAttribute('aria-hidden', 'true');

  form.prepend(inner);
  form.prepend(crest);
  form.prepend(canvas);

  const host: FxHost = {
    id: `fx-${hosts.length}`,
    form,
    input,
    crest,
    corners,
    canvas,
    ctx: canvas.getContext('2d'),
    particles: [],
    width: 0,
    height: 0
  };
  hosts.push(host);

  if (typeof ResizeObserver === 'function') {
    new ResizeObserver(() => resizeHost(host)).observe(form);
  }
  input.addEventListener('input', () => {
    if (isAnimating()) spawnParticle(host, true);
  });
  form.addEventListener('submit', () => {
    if (!isAnimating()) return;
    for (let i = 0; i < 10; i++) spawnParticle(host, true);
  });
}

export function initChatFx(): void {
  if (hosts.length) return;
  attachHost(els.composerForm, els.chatInput);
  attachHost(els.spotlight, els.spotlightInput);
}

export function setChatFxMode(effect: ChatEffect, reduced: boolean): void {
  currentEffect = effect;
  reduceMotion = reduced;
  for (const host of hosts) {
    if (effect === 'none') {
      host.crest.innerHTML = '';
      host.corners.innerHTML = '';
      clearHost(host);
    } else {
      const cfg = THEME_CONFIG[effect];
      host.crest.innerHTML = cfg.crest(`fx-g-${effect}-${host.id}`);
      host.corners.innerHTML = cfg.corners;
      host.particles.length = 0;
    }
  }
  syncLoop();
}

export function setChatFxCasting(isCasting: boolean): void {
  if (casting === isCasting) return;
  casting = isCasting;
  for (const host of hosts) {
    host.form.classList.toggle('fx-casting', casting);
    if (casting && isAnimating() && isHostVisible(host)) {
      for (let i = 0; i < 6; i++) spawnParticle(host, true);
    }
  }
}
