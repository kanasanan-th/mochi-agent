import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { ROSTER, buildMonster3D, pickMonster, loadForest3D } from './monsters3d.js';
import { VfxSystem } from './vfx.js';

// Colours are authored in plain sRGB and written straight to the canvas, so
// colour management is switched off (what you pick is what you get).
THREE.ColorManagement.enabled = false;

const PALETTES = {
  idle: { top: '#a3dcf7', bottom: '#63b4e8', deep: '#3f88cf', glow: '#9fe3ff', glowAmt: 0.0 },
  error: { top: '#9bb5cb', bottom: '#6a89a6', deep: '#496683', glow: '#b8d7f0', glowAmt: 0.0 },
  sleeping: { top: '#93c6e6', bottom: '#5a9dd0', deep: '#3a73b0', glow: '#9fe3ff', glowAmt: 0.0 },
  dragging: { top: '#b0e3f9', bottom: '#70bdeb', deep: '#4a94d4', glow: '#9fe3ff', glowAmt: 0.0 },
  happy: { top: '#b0ebfa', bottom: '#68c3ed', deep: '#3f93cf', glow: '#c8f6ff', glowAmt: 0.08 },
  excited: { top: '#bce6fc', bottom: '#72bff0', deep: '#478fd4', glow: '#ffe29c', glowAmt: 0.22 },
  confused: { top: '#9ecdf0', bottom: '#63a1da', deep: '#427bb8', glow: '#bce2ff', glowAmt: 0.0 },
  thinking_low: { top: '#98cef3', bottom: '#59a4df', deep: '#3973bc', glow: '#a6d4ff', glowAmt: 0.08 },
  thinking_medium: { top: '#a4d9f8', bottom: '#62b1e8', deep: '#3e84cb', glow: '#9fe3ff', glowAmt: 0.2 },
  thinking_high: { top: '#cdeeff', bottom: '#7ec9f6', deep: '#4da3ea', glow: '#ffe7a0', glowAmt: 0.62 }
};

const toColor = (hex) => new THREE.Color(hex);

// Nudge the cool body colours toward aqua so the gel sits with the green forest
// and the teal rune ring; warm glows (gold highlights) are left alone.
{
  const hsl = { h: 0, s: 0, l: 0 };
  const shift = (hex, dh, ds) => {
    new THREE.Color(hex).getHSL(hsl);
    if (hsl.h < 0.4) return hex; // warm: keep
    return `#${new THREE.Color().setHSL(hsl.h + dh, Math.min(1, hsl.s * ds), hsl.l).getHexString()}`;
  };
  for (const p of Object.values(PALETTES)) {
    p.top = shift(p.top, -0.045, 1.0);
    p.bottom = shift(p.bottom, -0.05, 1.05);
    p.deep = shift(p.deep, -0.05, 1.05);
    p.glow = shift(p.glow, -0.03, 1.0);
  }
}

// Seconds without any mouse movement or activity before the slime naps.
const SLEEP_AFTER = 45;
const LOOK_HOME = new THREE.Vector2(0, -0.1);
const LOOK_TMP = new THREE.Vector2();
// Battle staging: the slime shrinks to BATTLE_SLIME_SCALE so both monsters tower
// over it, and the two stand apart so the wide camera can frame them together.
const MONSTER_X = 1.15;
const BOSS_X = 1.35;
const SLIME_BATTLE_X = -0.78;
const BATTLE_SLIME_SCALE = 0.32;
// Scene intro: the arena and monster grow in with a little overshoot,
// and the slime warps in on a column of light.
const INTRO_FOREST = 0.55;
const INTRO_MONSTER_DELAY = 0.3;
const INTRO_MONSTER = 0.6;
const INTRO_SLIME_DELAY = 0.25;
const INTRO_SLIME = 0.5;
const INTRO_TOTAL = 1.5;
const easeOutBack = (x) => {
  const c1 = 1.5;
  const c3 = c1 + 1;
  const u = Math.min(1, Math.max(0, x));
  return 1 + c3 * Math.pow(u - 1, 3) + c1 * Math.pow(u - 1, 2);
};
const easeOutCubic = (x) => 1 - Math.pow(1 - Math.min(1, Math.max(0, x)), 3);
const FOREST_WIDTH = 4.3;
const FOREST_POS = { x: 0.3, y: -0.06, z: 0.0 };

// ---------------------------------------------------------------------------
// Pixel-art particle sprites (same visual language as the UI)
// ---------------------------------------------------------------------------
const PIXEL_SPRITES = {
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

function makePixelTexture(def) {
  const rows = def.rows;
  const w = rows[0].length;
  const h = rows.length;
  const pad = def.outline ? 1 : 0;
  const canvas = document.createElement('canvas');
  canvas.width = w + pad * 2;
  canvas.height = h + pad * 2;
  const ctx = canvas.getContext('2d');

  const filled = (x, y) => y >= 0 && y < h && x >= 0 && x < w && rows[y][x] === '#';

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

function makeGlowTexture() {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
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

// ---------------------------------------------------------------------------
// Shaders
// ---------------------------------------------------------------------------
const BODY_VERT = /* glsl */ `
  uniform float uCrawlPhase;
  uniform float uCrawlAmt;
  uniform float uCrawlDir;
  uniform vec2 uInertia;
  uniform float uRipple;
  uniform float uTime;
  varying vec3 vN;
  varying vec3 vV;
  varying vec3 vP;
  void main() {
    vec3 p = position;
    float topMask = clamp((p.y + 0.42) * 0.85, 0.0, 1.0);
    float baseMask = clamp(1.0 - (p.y + 0.5) * 0.72, 0.0, 1.0);

    // 1. Soft-body inertia lag: upper gel dome trails acceleration & overshoots on stop
    p.x += uInertia.x * topMask * topMask * 0.42;
    p.y += uInertia.y * topMask * 0.28;
    // Volume-preserving lateral bulge when vertically compressed by inertia
    float bulge = clamp(-uInertia.y * 0.16, -0.14, 0.18);
    p.x *= 1.0 + bulge * baseMask;
    p.z *= 1.0 + bulge * baseMask;

    // 2. Peristaltic fluid crawl wave along travel axis
    if (uCrawlAmt > 0.001) {
      float along = p.x * uCrawlDir;
      float wave = sin(uCrawlPhase - along * 2.2);
      p.x += uCrawlDir * wave * 0.12 * baseMask * uCrawlAmt;
      p.y += cos(uCrawlPhase - along * 1.9) * 0.075 * topMask * uCrawlAmt;
      p.x += uCrawlDir * (p.y + 0.45) * 0.07 * sin(uCrawlPhase) * uCrawlAmt;
      // Volume-preserving inchworm: lengthen along the travel axis, then thin
      // the other two axes by 1/sqrt(stretch) so the body never changes volume.
      float stretch = 1.0 + 0.12 * sin(uCrawlPhase - 0.6) * uCrawlAmt;
      p.x *= stretch;
      float thin = inversesqrt(stretch);
      p.z *= thin;
      p.y = (p.y + 0.5) * thin - 0.5;
    }

    // 3. Damped surface-tension ripple on impacts, eating, or casting skills
    if (uRipple > 0.002) {
      float rWave = sin(length(position.xz) * 7.5 - uTime * 18.0 + position.y * 4.0);
      p += normal * (rWave * 0.045 * uRipple * topMask);
    }

    // Keep underside softly clinging to ground plane
    p.y = max(p.y, -0.52);

    vP = position;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    vN = normalize(normalMatrix * normal);
    vV = normalize(-mv.xyz);
    gl_Position = projectionMatrix * mv;
  }
`;

const BODY_FRAG = /* glsl */ `
  precision highp float;
  uniform vec3 uTop;
  uniform vec3 uBottom;
  uniform vec3 uDeep;
  uniform vec3 uGlow;
  uniform float uGlowAmt;
  uniform float uBack;
  uniform float uDusk;
  uniform float uTime;
  uniform sampler2D uFace;
  uniform vec4 uFaceRect;
  varying vec3 vN;
  varying vec3 vV;
  varying vec3 vP;

  void main() {
    vec3 n = normalize(vN);
    vec3 v = normalize(vV);

    // Far wall of the jelly: darker, gives the body its depth.
    if (uBack > 0.5) {
      float e = pow(1.0 - abs(dot(n, v)), 1.4);
      vec3 c = mix(uDeep, uBottom, 0.25) + uGlow * uGlowAmt * 0.25;
      gl_FragColor = vec4(c, 0.26 + 0.30 * e);
      return;
    }

    float ndv = clamp(dot(n, v), 0.0, 1.0);
    float fres = pow(1.0 - ndv, 2.4);
    float h = clamp((vP.y + 0.5) / 1.4, 0.0, 1.0);
    float front = smoothstep(0.1, 0.55, n.z);

    // Smooth translucent 3D dome gradient (lighter near top, deeper at base).
    vec3 col = mix(uBottom, uTop, smoothstep(0.0, 0.88, h));

    // Soft subsurface core depth hugging the lower base & right curve
    // (no centered dark oval under the eyes that could read like a mouth).
    float baseDepth = smoothstep(0.38, -0.38, vP.y) * smoothstep(-0.2, 0.55, vP.x * 0.45 + 0.35);
    col = mix(col, uDeep, baseDepth * 0.36);

    // Smooth 3D directional shading from upper-left + soft bounce rim.
    vec3 L = normalize(vec3(-0.48, 0.78, 0.55));
    float ndl = clamp(dot(n, L), 0.0, 1.0);
    float lit = smoothstep(0.18, 0.62, ndl);
    col = mix(col * 0.90, col * 1.07 + 0.02, lit);

    // Pale rim.
    col = mix(col, vec3(0.88, 0.97, 1.0), fres * 0.5);

    // --- Gel interior (calibrated against a Cycles reference of the same body) ---
    // Thickness: the dome is deepest where the view ray runs through the middle,
    // so absorption deepens the colour there and thins toward the silhouette.
    float thick = pow(ndv, 0.8) * clamp((vP.y + 0.55) / 1.0, 0.25, 1.0);
    col = mix(col, uDeep * 1.08, thick * 0.22);

    // Nucleus: a soft glowing core floating inside the gel (bobs gently, and
    // brightens with the state's glow). Seen through the front wall, so it is
    // tinted by the gel and never reads as a hard sticker.
    vec2 cpos = vec2(0.04 * sin(uTime * 0.7), -0.2 + 0.05 * sin(uTime * 1.1));
    float cd = length((vP.xy - cpos) * vec2(1.0, 1.15));
    float core = exp(-cd * cd * 22.0);
    float halo = exp(-cd * cd * 5.0);
    vec3 coreCol = mix(uGlow, vec3(0.78, 0.95, 1.0), 0.5);
    float seen = smoothstep(0.0, 0.5, n.z);
    col += coreCol * (core * (0.05 + uGlowAmt * 0.3) + halo * 0.02) * seen;

    // Suspended micro-bubbles drifting upward, parallaxed by the view angle.
    float bub = 0.0;
    for (int i = 0; i < 6; i++) {
      float fi = float(i);
      float seed = fract(sin(fi * 12.9898 + 4.1) * 43758.5453);
      float seed2 = fract(sin(fi * 78.233 + 1.7) * 43758.5453);
      float life = fract(uTime * (0.025 + seed * 0.03) + seed2);
      vec2 bp = vec2((seed - 0.5) * 1.15 + 0.05 * sin(uTime * 0.6 + fi), -0.3 + life * 0.95) + n.xy * 0.04;
      float br = 0.018 + seed2 * 0.03;
      float d = length(vP.xy - bp);
      float ring = smoothstep(br, br * 0.8, d) - smoothstep(br * 0.8, br * 0.45, d);
      float spec = smoothstep(br * 0.45, 0.0, length(vP.xy - bp - vec2(-br * 0.35, br * 0.35)));
      bub += (ring * 0.35 + spec * 0.5) * smoothstep(0.0, 0.1, life) * smoothstep(1.0, 0.8, life);
    }
    col = mix(col, vec3(0.92, 0.98, 1.0), clamp(bub, 0.0, 0.7) * seen);

    // Environment reflection: soft sky dome + window, strongest at grazing angles.
    vec3 rv = reflect(-v, n);
    vec3 sky = mix(vec3(0.62, 0.78, 0.95), vec3(0.96, 0.99, 1.0), smoothstep(-0.2, 0.9, rv.y));
    float win = smoothstep(0.55, 0.62, dot(rv, normalize(vec3(-0.5, 0.7, 0.5))));
    col = mix(col, sky, fres * 0.28 + win * 0.18);

    // Dusk: the forest light is cooler and dimmer than the meadow's.
    col *= mix(vec3(1.0), vec3(0.84, 0.95, 0.94), uDusk);

    // Hard-edged highlights.
    vec2 hp = vP.xy - vec2(-0.5, 0.56);
    float ca = cos(-0.55);
    float sa = sin(-0.55);
    vec2 r = vec2(ca * hp.x - sa * hp.y, sa * hp.x + ca * hp.y);
    float hl = 1.0 - smoothstep(0.94, 1.0, length(r / vec2(0.30, 0.07)));
    vec2 hp2 = (vP.xy - vec2(-0.14, 0.70)) / vec2(0.06, 0.045);
    float hl2 = 1.0 - smoothstep(0.9, 1.0, length(hp2));
    float shine = clamp(hl + hl2, 0.0, 1.0) * smoothstep(0.1, 0.45, n.z);
    col = mix(col, vec3(1.0), shine * 0.95);

    col += uGlow * uGlowAmt * (0.3 + fres * 0.9);

    // Face is drawn into a canvas and projected onto the front of the dome.
    vec2 fuv = (vP.xy - uFaceRect.xy) / (uFaceRect.zw - uFaceRect.xy);
    float inRect = step(0.0, fuv.x) * step(fuv.x, 1.0) * step(0.0, fuv.y) * step(fuv.y, 1.0);
    vec4 f = texture2D(uFace, fuv) * inRect;
    float faceMask = f.a * smoothstep(0.35, 0.7, n.z);
    col = mix(col, f.rgb, faceMask);

    // Clearer gel: you can see the nucleus and bubbles through the front wall.
    float alpha = mix(0.46, 0.88, fres);
    alpha = max(alpha, faceMask);
    alpha = max(alpha, shine);
    gl_FragColor = vec4(col, alpha);
  }
`;

// Stylised-but-organic flame: a teardrop mask whose edge is eroded by scrolling
// noise (hard core, soft licking tips), with a hot rim colour near the edge.
const FLAME_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const FLAME_FRAG = /* glsl */ `
  precision highp float;
  uniform float uTime;
  uniform float uOpacity;
  uniform float uSeed;
  uniform vec3 uBase;
  uniform vec3 uHot;
  varying vec2 vUv;

  float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float vnoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y);
  }

  void main() {
    vec2 p = vec2(vUv.x * 2.0 - 1.0, vUv.y);
    // Teardrop: wide near the base, pinched toward the tip.
    float width = mix(0.78, 0.05, pow(vUv.y, 0.85));
    float sway = (vnoise(vec2(vUv.y * 2.5 - uTime * 1.8, uSeed)) - 0.5) * 0.45 * vUv.y;
    float d = abs(p.x - sway) / max(width, 0.001);
    float n = vnoise(vec2(p.x * 3.0 + uSeed, vUv.y * 4.0 - uTime * 2.6)) * 0.6
            + vnoise(vec2(p.x * 7.0 - uSeed, vUv.y * 9.0 - uTime * 4.2)) * 0.4;
    float edge = d + (n - 0.5) * 0.8 * (0.3 + vUv.y);
    float body = 1.0 - smoothstep(0.55, 1.0, edge);
    body *= smoothstep(0.0, 0.12, vUv.y) * (1.0 - smoothstep(0.78, 1.0, vUv.y + (n - 0.5) * 0.3));
    float rim = smoothstep(0.35, 0.95, edge) * body;
    vec3 col = mix(uBase, uHot, rim * 0.9 + vUv.y * 0.25);
    gl_FragColor = vec4(col, body * uOpacity);
  }
`;

// Skill effects: additive glow quads drawn procedurally.
//   kind 0 = Water Blade crescent with a trailing wake
//   kind 1 = Megiddo beam (white-hot core, jittering halo)
//   kind 2 = Steel Thread (thin bright filament with travelling shimmer)
const FX_FRAG = /* glsl */ `
  precision highp float;
  uniform float uTime;
  uniform float uOpacity;
  uniform float uKind;
  uniform float uSeed;
  uniform vec3 uColor;
  uniform vec3 uCore;
  varying vec2 vUv;

  float h11(float n) { return fract(sin(n * 91.345 + uSeed) * 47453.5453); }
  float vn(float x) { float i = floor(x); float f = fract(x); f = f * f * (3.0 - 2.0 * f); return mix(h11(i), h11(i + 1.0), f); }

  void main() {
    vec2 p = vUv * 2.0 - 1.0;
    float a = 0.0;
    float coreW = 0.0;
    if (uKind < 0.5) {
      // Crescent: outer disc minus an offset disc, tapering into a wake to the left.
      float outer = length(p - vec2(0.25, 0.0));
      float inner = length(p - vec2(-0.05, 0.0));
      float arc = smoothstep(0.62, 0.55, outer) * smoothstep(0.46, 0.56, inner);
      float tail = smoothstep(-0.95, -0.2, p.x) * smoothstep(0.38, 0.0, abs(p.y)) * 0.55 * step(p.x, 0.0);
      float halo = smoothstep(0.85, 0.3, outer) * 0.35;
      a = clamp(arc + tail + halo * smoothstep(0.35, 0.65, inner), 0.0, 1.0);
      coreW = arc;
    } else if (uKind < 1.5) {
      // Vertical beam: Gaussian core + wide halo, edges jitter like plasma.
      float jit = (vn(vUv.y * 14.0 - uTime * 40.0) - 0.5) * 0.14;
      float x = abs(p.x + jit);
      float core = exp(-x * x * 55.0);
      float halo = exp(-x * x * 5.0) * 0.7;
      float ends = smoothstep(0.0, 0.08, vUv.y) * smoothstep(1.0, 0.7, vUv.y);
      a = clamp(core + halo, 0.0, 1.0) * ends;
      coreW = core;
    } else {
      float y = abs(p.y);
      float core = exp(-y * y * 60.0);
      float halo = exp(-y * y * 6.0) * 0.35;
      float shimmer = 0.65 + 0.35 * sin(vUv.x * 60.0 - uTime * 50.0);
      float ends = smoothstep(0.0, 0.05, vUv.x) * smoothstep(1.0, 0.95, vUv.x);
      a = clamp(core * shimmer + halo, 0.0, 1.0) * ends;
      coreW = core;
    }
    vec3 col = mix(uColor, uCore, clamp(coreW, 0.0, 1.0));
    gl_FragColor = vec4(col, a * uOpacity);
  }
`;

function makeFxMaterial(kind, color, core, seed) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 1 },
      uKind: { value: kind },
      uSeed: { value: seed },
      uColor: { value: new THREE.Color(color) },
      uCore: { value: new THREE.Color(core) }
    },
    vertexShader: FLAME_VERT,
    fragmentShader: FX_FRAG,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  });
}

function setFxOpacity(mesh, v) {
  if (mesh.material.uniforms) mesh.material.uniforms.uOpacity.value = v;
  else mesh.material.opacity = v;
}

const RING_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const RING_FRAG = /* glsl */ `
  precision highp float;
  uniform float uTime;
  uniform float uAlpha;
  uniform float uLine;
  uniform vec3 uColor;
  varying vec2 vUv;

  float hash(float n) { return fract(sin(n * 91.345) * 47453.5453); }

  void main() {
    vec2 p = vUv * 2.0 - 1.0;
    float r = length(p);
    float a = atan(p.y, p.x);

    float outer = smoothstep(0.014 * uLine, 0.0, abs(r - 0.92));
    float mid   = smoothstep(0.010 * uLine, 0.0, abs(r - 0.70));
    float inner = smoothstep(0.010 * uLine, 0.0, abs(r - 0.46));

    // Rune band between the outer and middle rings.
    float cells = 28.0;
    float ang = (a + uTime * 0.35) / 6.2831853 * cells;
    float id = floor(ang);
    float seg = fract(ang);
    float band = step(0.76, r) * step(r, 0.87);
    float rune = band * step(0.18, seg) * step(seg, 0.82) * step(0.45, hash(id));

    // Counter-rotating ticks on the inner ring.
    float ang2 = (a - uTime * 0.5) / 6.2831853 * 12.0;
    float tick = step(0.50, r) * step(r, 0.62) * step(fract(ang2), 0.12);

    float edge = smoothstep(1.0, 0.9, r);
    float v = clamp(outer + mid * 0.8 + inner * 0.7 + rune * 0.8 + tick * 0.7, 0.0, 1.0);
    gl_FragColor = vec4(uColor, v * uAlpha * edge);
  }
`;

export class SlimeScene {
  constructor(canvas) {
    this.canvas = canvas;
    this.state = 'idle';
    this.effort = 'medium';
    this.stateTimer = 0;
    this.isSpeaking = false;

    this.lookTarget = new THREE.Vector2(0, 0);
    this.lookCurrent = new THREE.Vector2(0, 0);

    this.blinkTimer = 3.0;
    this.blinkAmount = 0;

    this.squashY = 1.0;
    this.sizeMul = 1.0;
    this.camKickState = { x: 0, y: 0, z: 0, roll: 0, shake: 0 };
    this.camTarget = { px: 0, py: 1.12, pz: 7.2, lx: 0, ly: 0.1, roll: 0, fov: 30 };
    this.camCur = { px: 0, py: 1.12, pz: 7.2, lx: 0, ly: 0.1, roll: 0, fov: 30 };
    this.squashVel = 0.0;
    this.hopY = 0.0;
    this.hopVel = 0.0;
    this.dragTilt = new THREE.Vector2(0, 0);
    this.dragTiltTarget = new THREE.Vector2(0, 0);

    // Idle life: small fidgets and a nap when nobody has moved the mouse for
    // a while.
    this.idleFor = 0;
    this.sleeping = false;
    this.cursorStill = 0;
    this.rawCursor = new THREE.Vector2(0, 0);
    this.fidget = null; // { type, age, dur, flag }
    this.fidgetTimer = 6 + Math.random() * 5;
    this.yawnAmt = 0;
    this.mode = 'edit';
    this.eatT = -1;
    this.eatGulped = false;

    this.runePulse = 0;
    this.particles = [];
    this.sprites = {};
    this.ambientAccum = 0;

    // Meadow stroll, Hipokute herb, cosmetics & RPG battle state
    this.meadowEnabled = true;
    this.battleEnabled = true;
    this.cosmetics = { darkAura: false, magicRing: false, halo: false, crown: false, prism: false };
    this.strollX = 0;
    this.strollTarget = 0;
    this.strollTimer = 3.0;
    this.hopCooldown = 0;
    this.crawlPhase = 0;
    this.crawlAmt = 0;
    this.crawlDir = 1;
    this.magicShowT = -1;
    // Soft-body secondary motion (spring-damper inertia + surface-tension ripple)
    this.prevStrollX = 0;
    this.prevHopY = 0;
    this.inertia = new THREE.Vector2(0, 0);
    this.inertiaVel = new THREE.Vector2(0, 0);
    this.rippleAmp = 0;
    this.grazingTuft = null;
    this.herbVisible = false;
    this.herbX = 0.68;
    this.herbTimer = 10;
    this.onHerbEaten = null;
    this.onSkillCast = null;
    // Idle life: foods, skill practice and what the app wants to hear about.
    this.onFoodEaten = null; // (kind) => void
    this.onIdleEvent = null; // ({ type, ... }) => void
    this.foods = {};
    this.foodKind = 'herb';
    this.pendingFood = null;
    this.foodFx = null;
    this.idleSkills = ['water_blade'];
    this.practice = null;
    this.forcePractice = false;
    this.dummyS = 0;
    this.dummyHit = 0;

    // Secondary motion for worn items + smoothed accessory fades (no popping).
    this.paused = false;
    this.accY = 0;
    this.accVel = 0;
    this.crownAmt = 0;
    this.haloAmt = 0;
    this.haloAngle = 0;
    this.auraAmt = 0;
    this.auraT = 0;
    this.orbAmt = 0;
    this.orbAngle = 0;
    this.orbFast = 1.3;
    this.orbRad = 0.98;
    this.hopWindup = 0;

    this.battle = {
      active: false,
      skill: 'water_blade',
      castTimer: 0,
      hitFlash: 0,
      orbs: [],
      hits: [],
      recoil: 0,
      baseScale: 1,
      charged: false
    };
    this.skillFx = [];

    this._initRenderer();
    this._initScene();
    this._buildMeadow();
    this._buildSlime();
    this._buildCosmetics();
    this._buildRing();
    this._buildAura();
    this._buildBattle();
    this.vfx = new VfxSystem(this.scene);
    for (const [name, def] of Object.entries(PIXEL_SPRITES)) {
      this.sprites[name] = makePixelTexture(def);
    }

    this.clock = new THREE.Clock();
    this.animFrameId = null;
    this._animate = this._animate.bind(this);
    this._animate();
  }

  _initRenderer() {
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      alpha: true,
      premultipliedAlpha: true,
      antialias: true,
      powerPreference: 'high-performance'
    });
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(this.canvas.clientWidth || 250, this.canvas.clientHeight || 250, false);
    this.renderer.setClearColor(0x000000, 0);
  }

  _initScene() {
    this.scene = new THREE.Scene();
    // 3-point studio lighting for true 3D depth on the monsters and arena
    // (does not alter the slime's custom ShaderMaterial).
    const hemi = new THREE.HemisphereLight(0xdff2ff, 0x2a3832, 1.15);
    const key = new THREE.DirectionalLight(0xfff5e4, 1.9);
    key.position.set(-2.2, 4.2, 3.4);
    const rim = new THREE.DirectionalLight(0x7cc4f2, 1.0);
    rim.position.set(2.8, 1.8, -2.2);
    this.scene.add(hemi, key, rim);

    // Image-based lighting: without an environment the PBR monsters have nothing
    // to reflect, which is the main reason they read as flat matte clay. The
    // slime uses its own shader, so this only affects the standard materials.
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.55;
    pmrem.dispose();

    // The camera frames far more than the slime itself so squash, hops and
    // particles never reach the canvas border (that would look like a frame).
    this.camera = new THREE.PerspectiveCamera(30, 1, 0.1, 50);
    this.camera.position.set(0, 1.12, 7.2);
    this.camera.lookAt(0, 0.1, 0);
  }

  // Plump dome with a flatter underside, after the slime reference sheet.
  _sculptSlimePoint(x, y, z) {
    let sx = x * 1.22;
    let sz = z * 1.12;
    let sy = y;
    if (sy < 0) {
      sy *= 0.5;
      const flare = 1 + Math.abs(sy) * 0.5;
      sx *= flare;
      sz *= flare;
    } else {
      sy *= 0.9;
    }
    return new THREE.Vector3(sx, sy, sz);
  }

  _buildSlime() {
    this.slimeRoot = new THREE.Group();
    this.scene.add(this.slimeRoot);

    const geo = new THREE.SphereGeometry(1.0, 72, 54);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const p = this._sculptSlimePoint(pos.getX(i), pos.getY(i), pos.getZ(i));
      pos.setXYZ(i, p.x, p.y, p.z);
    }
    geo.computeVertexNormals();

    // Face canvas: 1.6 x 0.9 local units, 200 px per unit.
    this.faceCanvas = document.createElement('canvas');
    this.faceCanvas.width = 320;
    this.faceCanvas.height = 180;
    this.faceCtx = this.faceCanvas.getContext('2d');
    this.faceTexture = new THREE.CanvasTexture(this.faceCanvas);
    this.faceTexture.generateMipmaps = false;
    this.faceTexture.minFilter = THREE.LinearFilter;

    const palette = PALETTES.idle;
    this.uniforms = {
      uTop: { value: toColor(palette.top) },
      uBottom: { value: toColor(palette.bottom) },
      uDeep: { value: toColor(palette.deep) },
      uGlow: { value: toColor(palette.glow) },
      uGlowAmt: { value: 0 },
      uCrawlPhase: { value: 0 },
      uCrawlAmt: { value: 0 },
      uCrawlDir: { value: 1 },
      uInertia: { value: new THREE.Vector2(0, 0) },
      uRipple: { value: 0 },
      uTime: { value: 0 },
      uDusk: { value: 0 },
      uBack: { value: 0 },
      uFace: { value: this.faceTexture },
      uFaceRect: { value: new THREE.Vector4(-0.8, -0.12, 0.8, 0.78) }
    };

    const makeMat = (back) => {
      const uniforms = { ...this.uniforms, uBack: { value: back ? 1 : 0 } };
      return new THREE.ShaderMaterial({
        uniforms,
        vertexShader: BODY_VERT,
        fragmentShader: BODY_FRAG,
        transparent: true,
        depthWrite: false,
        side: back ? THREE.BackSide : THREE.FrontSide
      });
    };

    this.backMesh = new THREE.Mesh(geo, makeMat(true));
    this.backMesh.renderOrder = 1;
    this.frontMesh = new THREE.Mesh(geo, makeMat(false));
    this.frontMesh.renderOrder = 2;
    this.slimeRoot.add(this.backMesh, this.frontMesh);
    this._buildSlimeInterior();
  }

  // Real objects inside the gel (seen through the clear front wall): a glowing
  // nucleus, suspended bubbles, and a soft shadow + caustic on the ground.
  _buildSlimeInterior() {
    const viewVert = `
      varying vec3 vN; varying vec3 vV;
      void main(){
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vN = normalize(normalMatrix * normal);
        vV = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }`;
    const glowFrag = `
      precision highp float;
      uniform vec3 uColor; uniform float uPower; uniform float uOpacity; uniform float uStrength;
      varying vec3 vN; varying vec3 vV;
      void main(){
        float ndv = abs(dot(normalize(vN), normalize(vV)));
        float c = pow(ndv, uPower);
        gl_FragColor = vec4(mix(uColor, vec3(1.0), c * 0.55) * uStrength, c * uOpacity);
      }`;
    const mkGlow = (power, opacity, strength) =>
      new THREE.ShaderMaterial({
        uniforms: {
          uColor: this.uniforms.uGlow, // shared: follows the state's glow colour
          uPower: { value: power },
          uOpacity: { value: opacity },
          uStrength: { value: strength }
        },
        vertexShader: viewVert,
        fragmentShader: glowFrag,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending
      });

    this.inner = new THREE.Group();
    this.core = new THREE.Mesh(new THREE.SphereGeometry(0.15, 28, 20), mkGlow(1.1, 0.95, 1.0));
    this.coreHalo = new THREE.Mesh(new THREE.SphereGeometry(0.36, 28, 20), mkGlow(2.4, 0.38, 1.0));
    this.core.renderOrder = this.coreHalo.renderOrder = 1.5;
    this.inner.add(this.coreHalo, this.core);

    const bubbleMat = new THREE.ShaderMaterial({
      vertexShader: viewVert,
      fragmentShader: `
        precision highp float;
        varying vec3 vN; varying vec3 vV;
        void main(){
          float ndv = abs(dot(normalize(vN), normalize(vV)));
          float rim = pow(1.0 - ndv, 2.2);
          float spec = smoothstep(0.82, 1.0, dot(normalize(vN), normalize(vec3(-0.4, 0.6, 0.7))));
          gl_FragColor = vec4(mix(vec3(0.75, 0.97, 1.0), vec3(1.0), spec), 0.10 + rim * 0.6 + spec * 0.5);
        }`,
      transparent: true,
      depthWrite: false
    });
    this.bubbles = [];
    const bubbleGeo = new THREE.SphereGeometry(1, 14, 10);
    for (let i = 0; i < 9; i++) {
      const m = new THREE.Mesh(bubbleGeo, bubbleMat);
      m.renderOrder = 1.6;
      const seed = (Math.sin(i * 12.9898 + 4.1) * 43758.5453) % 1;
      const a = Math.abs(seed);
      const b = Math.abs((Math.sin(i * 78.233 + 1.7) * 43758.5453) % 1);
      this.bubbles.push({
        mesh: m,
        bx: (a - 0.5) * 1.0,
        bz: (b - 0.5) * 0.5,
        r: 0.03 + b * 0.05,
        speed: 0.05 + a * 0.05,
        off: b
      });
      this.inner.add(m);
    }
    this.slimeRoot.add(this.inner);

    // Ground shadow (dark) and caustic (light that passes through the gel).
    const flat = (frag, order, blending) => {
      const mesh = new THREE.Mesh(
        new THREE.PlaneGeometry(1, 1),
        new THREE.ShaderMaterial({
          uniforms: { uOpacity: { value: 0.4 }, uColor: this.uniforms.uGlow },
          vertexShader:
            'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
          fragmentShader: frag,
          transparent: true,
          depthWrite: false,
          blending
        })
      );
      mesh.rotation.x = -Math.PI / 2;
      mesh.renderOrder = order;
      this.scene.add(mesh);
      return mesh;
    };
    this.shadow = flat(
      `
      precision highp float; uniform float uOpacity; varying vec2 vUv;
      void main(){ float r = length(vUv - 0.5) * 2.0; gl_FragColor = vec4(0.01, 0.04, 0.03, smoothstep(1.0, 0.15, r) * uOpacity); }`,
      -1,
      THREE.NormalBlending
    );
    this.caustic = flat(
      `
      precision highp float; uniform float uOpacity; uniform vec3 uColor; varying vec2 vUv;
      void main(){ float r = length(vUv - 0.5) * 2.0; float a = pow(smoothstep(0.9, 0.0, r), 2.0) * uOpacity;
        gl_FragColor = vec4(mix(uColor, vec3(0.7, 1.0, 0.9), 0.4), a); }`,
      -0.5,
      THREE.AdditiveBlending
    );
  }

  // Painterly anime meadow texture (curved sunlit grass blades + golden foxtail stalks).
  _makeMeadowTexture() {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 192;
    const ctx = c.getContext('2d');

    // Soft feathered meadow hill base (emerald base -> sunlit lime top)
    const hillGrad = ctx.createLinearGradient(0, 192, 0, 96);
    hillGrad.addColorStop(0, 'rgba(62, 148, 52, 0.92)');
    hillGrad.addColorStop(0.55, 'rgba(132, 209, 68, 0.88)');
    hillGrad.addColorStop(1, 'rgba(218, 240, 108, 0.0)');
    ctx.fillStyle = hillGrad;
    ctx.beginPath();
    ctx.moveTo(16, 176);
    ctx.quadraticCurveTo(256, 98, 496, 176);
    ctx.quadraticCurveTo(256, 194, 16, 176);
    ctx.fill();

    // Helper: draw one curved, tapered anime grass blade with sunlit gradient
    const drawBlade = (bx, by, h, lean, w, tipColor, baseColor) => {
      const grad = ctx.createLinearGradient(bx, by, bx + lean, by - h);
      grad.addColorStop(0, baseColor);
      grad.addColorStop(0.65, '#8ee04c');
      grad.addColorStop(1, tipColor);
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(bx - w, by);
      ctx.quadraticCurveTo(bx + lean * 0.35 - w * 0.3, by - h * 0.55, bx + lean, by - h);
      ctx.quadraticCurveTo(bx + lean * 0.45 + w * 0.3, by - h * 0.5, bx + w, by);
      ctx.closePath();
      ctx.fill();
    };

    // Dense painterly grass blades across the X-axis
    for (let i = 0; i < 95; i++) {
      const t = i / 94;
      const bx = 26 + t * 460 + Math.sin(i * 12.7) * 6;
      const edgeFade = Math.sin(t * Math.PI); // shorter at far edges, lush across center & flanks
      const by = 172 - edgeFade * 10 + Math.cos(i * 5.3) * 5;
      const h = (38 + (i % 5) * 14) * (0.45 + edgeFade * 0.65);
      const lean = (t - 0.5) * 32 + Math.sin(i * 3.7) * 18;
      const w = 2.4 + (i % 3) * 0.9;
      const tip = i % 3 === 0 ? '#e5f682' : i % 2 === 0 ? '#c3ef68' : '#a4e65a';
      const base = i % 2 === 0 ? '#459e3d' : '#58b447';
      drawBlade(bx, by, h, lean, w, tip, base);
    }

    // Delicate golden-green foxtail / meadow wheat stalks on left & right flanks (matching reference!)
    const drawStalk = (sx, sy, h, lean) => {
      ctx.strokeStyle = '#6db843';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.quadraticCurveTo(sx + lean * 0.4, sy - h * 0.55, sx + lean, sy - h);
      ctx.stroke();

      // Sunlit wheat/foxtail grains along upper 42% of stalk
      for (let g = 0; g < 8; g++) {
        const p = 0.58 + (g / 7) * 0.4;
        const gx = sx + lean * p;
        const gy = sy - h * p;
        const ang = Math.atan2(-h, lean);
        ctx.fillStyle = g > 4 ? '#edf595' : '#cbe86b';
        for (const side of [-1, 1]) {
          ctx.save();
          ctx.translate(gx, gy);
          ctx.rotate(ang + side * 0.65);
          ctx.beginPath();
          ctx.ellipse(0, -4, 2.2, 5.2, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      }
    };

    drawStalk(64, 174, 96, -24);
    drawStalk(92, 172, 112, -10);
    drawStalk(418, 172, 116, 14);
    drawStalk(446, 174, 102, 26);
    drawStalk(466, 176, 86, 34);

    // Soft horizontal & bottom fade so there are zero hard edges
    ctx.globalCompositeOperation = 'destination-in';
    const mask = ctx.createRadialGradient(256, 132, 80, 256, 132, 252);
    mask.addColorStop(0, 'rgba(0,0,0,1)');
    mask.addColorStop(0.78, 'rgba(0,0,0,0.95)');
    mask.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = mask;
    ctx.fillRect(0, 0, 512, 192);

    const tex = new THREE.CanvasTexture(c);
    tex.needsUpdate = true;
    return tex;
  }

  // Wide sunlit painterly anime meadow strictly BEHIND the slime (spread along X-axis).
  _buildMeadow() {
    this.meadow = new THREE.Group();
    this.meadow.position.set(0, -0.06, -0.56);

    const meadowTex = this._makeMeadowTexture();
    const backdrop = new THREE.Mesh(
      new THREE.PlaneGeometry(3.65, 1.38),
      new THREE.MeshBasicMaterial({ map: meadowTex, transparent: true, depthWrite: false })
    );
    backdrop.position.set(0, 0.42, 0);
    backdrop.renderOrder = -2;
    this.meadow.add(backdrop);
    this.meadowBackdrop = backdrop;

    // Keep grassBlades array for gentle wind sway (subtle curved accent stalks)
    this.grassBlades = [];

    // Edible sunlit meadow tufts on left & right flanks (curved painted sprites, no spiky cones!)
    const tuftCanvas = document.createElement('canvas');
    tuftCanvas.width = 96;
    tuftCanvas.height = 96;
    const tctx = tuftCanvas.getContext('2d');
    const drawTuftBlade = (x, h, lean, col) => {
      const g = tctx.createLinearGradient(x, 90, x + lean, 90 - h);
      g.addColorStop(0, '#4ea842');
      g.addColorStop(0.6, '#9ce656');
      g.addColorStop(1, col);
      tctx.fillStyle = g;
      tctx.beginPath();
      tctx.moveTo(x - 5, 90);
      tctx.quadraticCurveTo(x + lean * 0.4, 90 - h * 0.55, x + lean, 90 - h);
      tctx.quadraticCurveTo(x + lean * 0.5 + 4, 90 - h * 0.5, x + 5, 90);
      tctx.closePath();
      tctx.fill();
    };
    drawTuftBlade(44, 62, -22, '#daf278');
    drawTuftBlade(48, 76, -4, '#ecfa96');
    drawTuftBlade(52, 66, 20, '#d0ef6e');
    const tuftTex = new THREE.CanvasTexture(tuftCanvas);

    this.edibleTufts = [];
    const tuftXs = [-1.18, -0.78, 0.78, 1.18];
    for (let tIdx = 0; tIdx < tuftXs.length; tIdx++) {
      const tx = tuftXs[tIdx];
      const tuft = new THREE.Mesh(
        new THREE.PlaneGeometry(0.48, 0.48),
        new THREE.MeshBasicMaterial({ map: tuftTex, transparent: true, depthWrite: false })
      );
      tuft.position.set(tx, 0.22, 0.08);
      tuft.renderOrder = -1;
      tuft.userData = { x: tx, regrow: 1, phase: tIdx * 1.4 };
      this.meadow.add(tuft);
      this.edibleTufts.push(tuft);
    }

    // Glowing Hipokute herb (Tensura) on left/right flank behind slime
    this.herb = new THREE.Group();
    const leafMat = new THREE.MeshBasicMaterial({ color: 0x6ef0be, depthWrite: false });
    const budMat = new THREE.MeshBasicMaterial({ color: 0xd0f8ff, depthWrite: false });
    for (let i = 0; i < 3; i++) {
      const leaf = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.28, 5), leafMat);
      leaf.position.y = 0.14;
      leaf.rotation.z = (i - 1) * 0.46;
      leaf.renderOrder = -1;
      this.herb.add(leaf);
    }
    const bud = new THREE.Mesh(new THREE.SphereGeometry(0.065, 12, 12), budMat);
    bud.position.y = 0.29;
    bud.renderOrder = -1;
    this.herb.add(bud);
    this.herb.position.set(this.herbX, 0.02, 0.12);
    this.herb.visible = false;
    this.meadow.add(this.herb);
    this.herb.userData.base = 1.45;
    this.foods.herb = this.herb;
    this._buildFoods();
    this._buildDummy();

    this.scene.add(this.meadow);
  }

  // Extra treats that turn up in the meadow: each one is eaten differently.
  _buildFoods() {
    const basic = (color, extra = {}) => new THREE.MeshBasicMaterial({ color, depthWrite: false, ...extra });
    const addTo = (g, mesh, y = 0, order = -1) => {
      mesh.position.y = y;
      mesh.renderOrder = order;
      g.add(mesh);
      return mesh;
    };

    // Berries: a cluster on a short leafy stem.
    const berry = new THREE.Group();
    [
      [-0.07, 0.07, 0.075],
      [0.06, 0.06, 0.07],
      [0, 0.17, 0.08]
    ].forEach(([x, y, r], i) => {
      const b = new THREE.Mesh(new THREE.SphereGeometry(r, 14, 12), basic(i === 2 ? 0xc78bff : 0x9a62f0));
      b.position.x = x;
      addTo(berry, b, y);
      const shine = new THREE.Mesh(new THREE.SphereGeometry(r * 0.22, 8, 8), basic(0xf3e3ff));
      shine.position.set(x - r * 0.35, y + r * 0.35, r * 0.7);
      shine.renderOrder = -1;
      berry.add(shine);
    });
    const leaf = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.18, 5), basic(0x6ee08a));
    leaf.rotation.z = -0.9;
    leaf.position.x = 0.07;
    addTo(berry, leaf, 0.24);
    // Mushroom: cream stem, orange cap with pale dots.
    const mush = new THREE.Group();
    addTo(mush, new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.06, 0.14, 12), basic(0xf4e8cf)), 0.07);
    addTo(
      mush,
      new THREE.Mesh(new THREE.SphereGeometry(0.15, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2), basic(0xff8a4a)),
      0.14
    );
    [
      [-0.06, 0.25, 0.1],
      [0.07, 0.23, 0.05],
      [0, 0.29, -0.02]
    ].forEach(([x, y, z]) => {
      const d = new THREE.Mesh(new THREE.SphereGeometry(0.022, 8, 8), basic(0xfff3df));
      d.position.set(x, y, z + 0.06);
      d.renderOrder = -1;
      mush.add(d);
    });
    // Data crystal: floats and glows (given as a reward for finished work).
    const crystal = new THREE.Group();
    const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.12, 0), basic(0x7ff0ff));
    gem.scale.set(0.75, 1.3, 0.75);
    addTo(crystal, gem, 0.22);
    const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.07, 0), basic(0xffffff));
    core.scale.set(0.75, 1.3, 0.75);
    addTo(crystal, core, 0.22, 0);
    const glowSprite = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: makeGlowTexture(),
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        color: 0x6fe8ff
      })
    );
    glowSprite.scale.set(0.9, 0.9, 1);
    glowSprite.position.y = 0.22;
    crystal.add(glowSprite);
    crystal.userData.spin = gem;
    for (const [kind, g] of Object.entries({ berry, mushroom: mush, crystal })) {
      g.userData.base = 1.5;
      g.position.set(0.68, 0.02, 0.12);
      g.visible = false;
      this.meadow.add(g);
      this.foods[kind] = g;
    }
  }

  // A straw-and-wood training target the slime practises on when idle.
  _buildDummy() {
    const d = new THREE.Group();
    const wood = new THREE.MeshBasicMaterial({ color: 0x8a5a34 });
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.045, 0.55, 8), wood);
    post.position.y = 0.275;
    d.add(post);
    const base = new THREE.Mesh(
      new THREE.CylinderGeometry(0.16, 0.18, 0.04, 14),
      new THREE.MeshBasicMaterial({ color: 0x5b3b22 })
    );
    base.position.y = 0.02;
    d.add(base);
    const board = new THREE.Group();
    [
      [0.19, 0xf4efe2],
      [0.145, 0xd8453d],
      [0.1, 0xf4efe2],
      [0.055, 0xd8453d],
      [0.02, 0xffc84a]
    ].forEach(([r, c], i) => {
      const ring = new THREE.Mesh(new THREE.CircleGeometry(r, 28), new THREE.MeshBasicMaterial({ color: c }));
      ring.position.z = 0.002 * (i + 1);
      board.add(ring);
    });
    board.position.set(0, 0.5, 0.03);
    d.add(board);
    d.userData.board = board;
    d.position.set(0.98, -0.5, 0.1);
    d.visible = false;
    d.scale.setScalar(0.001);
    this.dummy = d;
    this.scene.add(d);
  }

  // The thing on the grass right now; reuses the herb slot and its stroll logic.
  _spawnFood(kind) {
    if (!this.foods[kind]) kind = 'herb';
    this.pendingFood = null;
    this.foodKind = kind;
    for (const [k, g] of Object.entries(this.foods)) g.visible = k === kind;
    this.herb = this.foods[kind];
    this.herbVisible = true;
    this.grazingTuft = null;
    this.herbX = Math.random() < 0.5 ? -0.96 : 0.96;
    this.herb.position.x = this.herbX;
    this.herb.visible = true;
    this.strollTarget = this.herbX * 0.68;
    if (kind === 'crystal') this.emitParticles('sparkles', 4);
  }

  // Puts a treat on the grass (e.g. a data crystal after a finished job). If the
  // slime is busy or asleep it appears as soon as it is free.
  dropFood(kind = 'crystal') {
    if (!this.foods[kind]) return;
    this.pendingFood = kind;
    this.herbTimer = 0;
    if (this.herbVisible && kind === 'crystal') this._spawnFood(kind);
  }

  _eatFood(kind) {
    switch (kind) {
      case 'berry':
        this.eat('bubbles');
        this.emitParticles('sparkles', 4);
        this._bounce(0.3, 1.4);
        this.foodFx = { color: '#c58cff', amt: 0.5, t: 1.6, dur: 1.6 };
        break;
      case 'mushroom':
        this.eat('exclaim');
        this._bounce(0.55, 3.1);
        this.foodFx = { color: '#ffb27a', amt: 0.35, t: 1.2, dur: 1.2 };
        break;
      case 'crystal':
        this.eat('sparkles');
        this.emitParticles('lightning', 3);
        this.runePulse = 1;
        this._camKick({ z: -0.6, shake: 0.25 });
        this.foodFx = { color: '#8ff3ff', amt: 0.9, t: 2.2, dur: 2.2 };
        // A burst of power: it wants to try a skill right away.
        this.forcePractice = true;
        this.fidgetTimer = 1.4;
        break;
      default:
        this.eat('sparkles');
    }
    this.onFoodEaten?.(kind);
    if (kind === 'herb') this.onHerbEaten?.();
  }

  // Which skills the slime may practise on its own (the ones it has unlocked).
  setIdleSkills(list) {
    this.idleSkills = Array.isArray(list) && list.length ? list.slice() : ['water_blade'];
  }

  // Plays a named fidget now (used by the sandbox and for testing).
  forceFidget(type, opts = {}) {
    this.finishBattle(false, true);
    this.setState('idle');
    this.sleeping = false;
    this.practice = null;
    if (type === 'practice') {
      this._startPractice(opts.skill);
      return;
    }
    if (type === 'magic') {
      this.castIdleMagic();
      return;
    }
    this._startFidget(type);
  }

  _startPractice(skill) {
    if (this.battle.active || !this.idleSkills.length) return false;
    const pick = skill || this.idleSkills[Math.floor(Math.random() * this.idleSkills.length)];
    const heavy = pick === 'black_hole' || pick === 'megiddo';
    this.practice = { skill: pick, phase: 'walk', t: 0, casts: 0, maxCasts: heavy ? 1 : 2, wait: 1 };
    this.herbVisible = false;
    for (const g of Object.values(this.foods)) g.visible = false;
    this.strollTimer = 99;
    this.onIdleEvent?.({ type: 'practice', skill: pick });
    return true;
  }

  _endPractice() {
    this.practice = null;
    this.strollTimer = 2 + Math.random() * 2;
  }

  _updatePractice(dt, t) {
    const pr = this.practice;
    // Dummy grows in and out like the arena does.
    const want = pr ? 1 : 0;
    this.dummyS += (want - this.dummyS) * Math.min(1, dt * 7);
    const sc = Math.max(0.001, easeOutBack(this.dummyS));
    this.dummy.visible = this.dummyS > 0.02;
    this.dummy.scale.setScalar(sc);
    this.dummyHit = Math.max(0, this.dummyHit - dt * 1.8);
    this.dummy.rotation.z = Math.sin(t * 34) * 0.16 * this.dummyHit;
    this.dummy.userData.board.scale.setScalar(1 + this.dummyHit * 0.12);
    if (!pr) return;
    if (this.state !== 'idle' || this.battle.active || this.sleeping) {
      this._endPractice();
      return;
    }
    pr.t += dt;
    this.strollTimer = 99;
    const homeX = -0.55;
    if (pr.phase === 'walk') {
      this.strollTarget = homeX;
      if (Math.abs(this.strollX - homeX) < 0.12 && this.hopY < 0.01) {
        pr.phase = 'aim';
        pr.t = 0;
        this.runePulse = 1;
        this.emitParticles('sparkles', 3);
      } else if (pr.t > 9) {
        this._endPractice();
      }
    } else if (pr.phase === 'aim') {
      this.strollTarget = this.strollX;
      if (pr.t > 0.6) {
        const from = new THREE.Vector3(this.strollX + 0.25, -0.3, 0.14);
        const to = new THREE.Vector3(0.88, -0.1, 0.12);
        const hits = this._castAt(pr.skill, { from, to, groundY: -0.5 });
        this.vfx.schedule(hits[0] ?? 0.3, () => {
          this.dummyHit = 1;
        });
        this._castKick(pr.skill);
        pr.wait = (hits[hits.length - 1] ?? 0.4) + (pr.skill === 'black_hole' ? 0.6 : 0.8);
        pr.phase = 'watch';
        pr.t = 0;
      }
    } else if (pr.phase === 'watch') {
      if (pr.t > pr.wait) {
        pr.casts += 1;
        if (pr.casts < pr.maxCasts) {
          pr.phase = 'aim';
          pr.t = 0;
        } else {
          pr.phase = 'cheer';
          pr.t = 0;
          this._bounce(0.4, 2.8);
          this.emitParticles('sparkles', 6);
        }
      }
    } else if (pr.phase === 'cheer' && pr.t > 1.1) {
      this._endPractice();
    }
  }

  // Unlockable 3D accessories: Dual Radiant Halo, Demon Lord Dark Aura, Orbiting Mana Orbs & Mini Crown.
  _buildCosmetics() {
    // 1. Upgraded Dual Rotating Radiant Halo + 4 Orbiting Light Shards
    this.halo = new THREE.Group();
    const haloOuter = new THREE.Mesh(
      new THREE.TorusGeometry(0.46, 0.026, 12, 42),
      new THREE.MeshBasicMaterial({ color: 0xbef0ff, transparent: true, opacity: 0.88 })
    );
    haloOuter.rotation.x = Math.PI / 2;
    const haloInner = new THREE.Mesh(
      new THREE.TorusGeometry(0.32, 0.014, 10, 32),
      new THREE.MeshBasicMaterial({ color: 0xffe9a8, transparent: true, opacity: 0.8 })
    );
    haloInner.rotation.x = Math.PI / 2;
    this.halo.add(haloOuter, haloInner);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      const shard = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.045),
        new THREE.MeshBasicMaterial({ color: i % 2 === 0 ? 0xffffff : 0x8be2ff, transparent: true, opacity: 0.92 })
      );
      shard.position.set(Math.cos(a) * 0.46, 0, Math.sin(a) * 0.46);
      this.halo.add(shard);
    }
    this.haloShards = this.halo.children.slice(2);
    this.halo.rotation.order = 'XZY'; // tilt (X/Z) wraps the spin (Y)
    this.halo.position.set(0, 1.18, 0);
    this.halo.visible = false;
    for (const m of this.halo.children) m.renderOrder = 6;
    this.slimeRoot.add(this.halo);

    // 2. Demon Lord Dark Aura (swirling obsidian + electric violet-indigo flame wisps)
    this.darkAura = new THREE.Group();
    this.darkWisps = [];
    for (let i = 0; i < 12; i++) {
      const isCore = i % 2 === 0;
      // Soft noise-eroded flame tongue (billboard quad + flame shader) instead
      // of a hard-edged cone: dark obsidian core tongues and violet-lit edges.
      const wisp = new THREE.Mesh(
        new THREE.PlaneGeometry(isCore ? 0.34 : 0.26, isCore ? 0.62 : 0.5),
        new THREE.ShaderMaterial({
          uniforms: {
            uTime: { value: 0 },
            uOpacity: { value: 0 },
            uSeed: { value: i * 1.37 },
            uBase: { value: new THREE.Color(isCore ? 0x1a102b : 0x5a2fe0) },
            uHot: { value: new THREE.Color(isCore ? 0x6a3fd0 : 0xc9b3ff) }
          },
          vertexShader: FLAME_VERT,
          fragmentShader: FLAME_FRAG,
          transparent: true,
          depthWrite: false,
          blending: isCore ? THREE.NormalBlending : THREE.AdditiveBlending
        })
      );
      const angle = (i / 12) * Math.PI * 2;
      const rad = 0.78 + (i % 3) * 0.14;
      wisp.userData = { angle, rad, phase: i * 0.85, speed: 1.4 + (i % 3) * 0.45 };
      wisp.renderOrder = 0;
      this.darkAura.add(wisp);
      this.darkWisps.push(wisp);
    }
    this.darkAura.visible = false;
    this.scene.add(this.darkAura);

    // 3. Orbiting Mana Crystals (shown with Magic Ring or during Magic Practice!)
    this.manaOrbs = new THREE.Group();
    this.manaOrbList = [];
    for (let i = 0; i < 3; i++) {
      const orb = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.075),
        new THREE.MeshBasicMaterial({ color: i === 1 ? 0xffe599 : 0x8be2ff, transparent: true, opacity: 0.92 })
      );
      orb.renderOrder = 6;
      orb.userData = { offset: (i / 3) * Math.PI * 2 };
      this.manaOrbs.add(orb);
      this.manaOrbList.push(orb);
    }
    this.manaOrbs.visible = false;
    this.scene.add(this.manaOrbs);

    // 4. Sovereign Mini Crown
    this.crown = new THREE.Group();
    const goldMat = new THREE.MeshBasicMaterial({ color: 0xf4cc68 });
    const rimMat = new THREE.MeshBasicMaterial({ color: 0x244263 });
    const gemMat = new THREE.MeshBasicMaterial({ color: 0x7cc4f2 });
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.2, 0.11, 18), goldMat);
    const bandEdge = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.21, 0.03, 18), rimMat);
    bandEdge.position.y = -0.05;
    this.crown.add(bandEdge, band);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      const spike = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.13, 4), goldMat);
      spike.position.set(Math.cos(a) * 0.19, 0.1, Math.sin(a) * 0.19);
      this.crown.add(spike);
    }
    const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.055), gemMat);
    gem.position.set(0, 0.03, 0.23);
    this.crown.add(gem);
    this.crown.position.set(0, 0.94, 0.02);
    this.crown.rotation.x = 0.08;
    this.crown.visible = false;
    for (const m of this.crown.children) m.renderOrder = 6;
    this.slimeRoot.add(this.crown);
  }

  // Special idle behavior: Mochi levitates, spins arcane orbs & unleashes a magic pulse!
  castIdleMagic() {
    this._poke();
    if (this.magicShowT >= 0) return; // already mid-cast: don't snap the lift back to 0
    this.magicShowT = 0;
    this.runePulse = 1;
    this.rippleAmp = Math.max(this.rippleAmp, 0.7);
    this.onSkillCast?.('megiddo');
  }

  // 3D battle stage: a roster of monsters (built on first use) on a forest arena.
  _buildBattle() {
    this.monster = new THREE.Group();
    this.monsters = {};
    this.monsterId = 'swee';
    this.intro = null;
    this.introW = { forest: 1, monster: 1 };

    // Column of light the slime warps in on: soft streaks, brightest at the floor.
    this.warp = new THREE.Mesh(
      new THREE.CylinderGeometry(0.34, 0.34, 1.7, 32, 1, true),
      new THREE.ShaderMaterial({
        uniforms: { uOpacity: { value: 0 }, uTime: { value: 0 } },
        vertexShader:
          'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
        fragmentShader: `
          precision highp float;
          uniform float uOpacity; uniform float uTime; varying vec2 vUv;
          void main(){
            float h = vUv.y;                              // 0 = floor, 1 = top
            float fade = pow(1.0 - h, 1.6) * smoothstep(0.0, 0.06, h);
            float streak = 0.45 + 0.55 * pow(abs(sin(vUv.x * 62.83 + uTime * 3.0)), 4.0);
            vec3 col = mix(vec3(0.45, 0.85, 1.0), vec3(1.0), pow(1.0 - h, 3.0));
            gl_FragColor = vec4(col, fade * streak * uOpacity);
          }`,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide
      })
    );
    this.warp.renderOrder = 4;
    this.warp.visible = false;
    this.scene.add(this.warp);
    this.monster.position.set(MONSTER_X, 0, 0.06);
    this.monster.visible = false;
    this.scene.add(this.monster);

    // Forest arena under the fighters (loads in the background; shown only in battle).
    loadForest3D(FOREST_WIDTH).then((forest) => {
      if (!forest || this.disposed) return;
      forest.position.set(FOREST_POS.x, FOREST_POS.y, FOREST_POS.z);
      forest.visible = false;
      this.forest = forest;
      this.scene.add(forest);
      forest.updateMatrixWorld(true);
      this.groundSlimeY = this._sampleGround(SLIME_BATTLE_X, 0);
      if (this.monsterX != null) this.groundY = this._sampleGround(this.monsterX, 0.06);
    });
  }

  // Height of the forest floor at (x, z), so fighters stand on it instead of floating or sinking.
  _sampleGround(x, z) {
    if (!this.forest) return 0;
    const ray = new THREE.Raycaster(new THREE.Vector3(x, 5, z), new THREE.Vector3(0, -1, 0));
    const hits = ray.intersectObject(this.forest, true);
    return hits.length ? hits[hits.length - 1].point.y : this.forest.position.y;
  }

  setRpgPrefs({ meadow, battle, cosmetics } = {}) {
    if (typeof meadow === 'boolean') {
      this.meadowEnabled = meadow;
      if (this.meadow) this.meadow.visible = meadow;
      if (!meadow) {
        this.herbVisible = false;
        if (this.herb) this.herb.visible = false;
      }
    }
    if (typeof battle === 'boolean') {
      this.battleEnabled = battle;
      if (!battle && this.battle.active) this.finishBattle(false, true);
    }
    if (cosmetics && typeof cosmetics === 'object') {
      this.cosmetics = { ...this.cosmetics, ...cosmetics };
    }
  }

  // The monster model for `id`, built the first time it is needed.
  _monsterModel(id) {
    if (!this.monsters[id]) {
      const g = buildMonster3D(id);
      g.visible = false;
      this.monster.add(g);
      this.monsters[id] = g;
    }
    return this.monsters[id];
  }

  startBattle({ mode = 'ask', effort = 'medium', unlockedSkills = ['water_blade'], monster, skill } = {}) {
    if (!this.battleEnabled) return;
    const pool = skill ? [skill] : this._skillPool(unlockedSkills, mode, effort);
    const firstSkill = pool[Math.floor(Math.random() * pool.length)];

    const id = ROSTER[monster] ? monster : pickMonster({ mode, effort });
    const isBoss = ROSTER[id].tier === 'boss';
    for (const g of Object.values(this.monsters)) g.visible = false;
    this.monsterId = id;
    this._monsterModel(id).visible = true;
    this.battle.isBoss = isBoss;

    this.monsterX = ROSTER[id].x ?? (isBoss ? BOSS_X : MONSTER_X);
    // Stand on the forest floor wherever this monster is placed.
    this.groundY = this.forest ? this._sampleGround(this.monsterX, 0.06) : 0;
    const scale = 1;
    this.monster.scale.setScalar(scale);
    this.monster.position.set(this.monsterX ?? MONSTER_X, 0, 0.06);
    this.monster.visible = true;
    this.battle.baseScale = scale;
    this.battle.hits.length = 0;
    this.battle.recoil = 0;
    this.battle.charged = false;

    // Warp the slime straight onto its spot; arena and monster grow in.
    this.intro = { t: 0 };
    this.introW = { forest: 0, monster: 0 };
    this.strollX = SLIME_BATTLE_X;
    this.prevStrollX = SLIME_BATTLE_X;
    this.strollTarget = SLIME_BATTLE_X;
    this.sizeMul = BATTLE_SLIME_SCALE;
    this.hopY = 0;
    this.hopVel = 0;
    this.runePulse = 1;
    this.warpSparked = false;

    this.battle.active = true;
    this.battle.skill = firstSkill;
    this.battle.pool = pool;
    this.battle.lastSkill = null;
    this.battle.castTimer = 0.5;
    this.battle.hitFlash = 0;
  }

  // Skills the slime can cast, by tier of work.
  _skillPool(unlocked, mode, effort) {
    const has = (id) => unlocked.includes(id);
    const pool = [];
    if (effort === 'high') {
      for (const id of ['megiddo', 'black_hole', 'black_flame', 'lightning', 'fireball']) if (has(id)) pool.push(id);
    } else if (mode === 'edit') {
      for (const id of ['steel_thread', 'fireball', 'ice_shards', 'slime_bullet', 'lightning'])
        if (has(id)) pool.push(id);
    } else {
      for (const id of ['water_blade', 'slime_bullet', 'fireball', 'ice_shards']) if (has(id)) pool.push(id);
    }
    return pool.length ? pool : ['water_blade'];
  }

  _pickSkill() {
    const pool = this.battle.pool;
    if (!pool || pool.length <= 1) return this.battle.skill;
    let id;
    do {
      id = pool[Math.floor(Math.random() * pool.length)];
    } while (id === this.battle.lastSkill);
    return id;
  }

  _spawnSkillFx(skill) {
    this.battle.lastSkill = skill;
    const spec = ROSTER[this.monsterId];
    const gy = this.groundY ?? 0;
    const targetX = this.monster.position.x;
    const targetY = gy + Math.max(0.34, (spec?.height ?? 1.2) * 0.45);
    const hits = this._castAt(skill, {
      from: new THREE.Vector3(this.strollX + 0.25, (this.groundSlimeY ?? 0) + 0.2, 0.14),
      to: new THREE.Vector3(targetX - 0.1, targetY, 0.12),
      groundY: gy
    });
    // The hit lands when the projectile arrives, not when it is cast.
    for (const d of hits) this.battle.hits.push(d);
    this.battle.charged = false;
    this._castKick(skill);
  }

  // Slime's recoil and camera nudge when a skill leaves it.
  _castKick(skill) {
    this.squashVel += 3.0; // release of the wind-up
    const heavy = skill === 'megiddo' || skill === 'black_hole' || skill === 'lightning';
    this._camKick({ z: 0.35, x: -0.2, shake: heavy ? 0.5 : 0.15 });
    this.inertiaVel.x -= 2.4;
    this.rippleAmp = Math.max(this.rippleAmp, 0.85);
    this.onSkillCast?.(skill);
  }

  // Plays one skill from `from` to `to` (battle or practice) and returns the
  // delays, in seconds, at which each hit lands.
  _castAt(skill, { from, to, groundY }) {
    const startX = from.x;
    const targetX = to.x + 0.1;
    const targetY = to.y;
    const gy = groundY;
    const hitAt = (delay, fn) => this.vfx.schedule(delay, fn);
    const HIT_DELAY = { water_blade: 0.34, steel_thread: 0.12, black_flame: 0.1, megiddo: 0.14 };
    if (skill === 'fireball') {
      this.vfx.fireball(from, to);
      return [0.6];
    }
    if (skill === 'slime_bullet') {
      this.vfx.slimeBullet(from, to);
      return [0.5];
    }
    if (skill === 'black_hole') {
      this.vfx.blackHole(new THREE.Vector3(targetX - 0.15, targetY, 0.25));
      return [0.8, 1.1, 1.4, 1.75];
    }
    if (skill === 'lightning') {
      this.vfx.lightning(to);
      return [0.12, 0.2];
    }
    if (skill === 'ice_shards') {
      this.vfx.iceShards(from, to);
      return [0.4, 0.52, 0.64];
    }
    // The older skills keep their sprite and now land with a shared impact burst.
    const IMPACT = {
      water_blade: { color: 0x4fc3ff, color2: 0xe8fbff, power: 0.9, sparks: 20, drops: true },
      steel_thread: { color: 0xbfdcff, color2: 0xffffff, power: 0.8, sparks: 18 },
      megiddo: { color: 0x7fe6ff, color2: 0xffffff, power: 1.6, sparks: 30, ground: true, groundY: gy },
      black_flame: { color: 0x8a4dff, color2: 0xd9c2ff, power: 1.3, sparks: 24, smoke: true }
    };
    if (IMPACT[skill]) {
      hitAt(HIT_DELAY[skill] ?? 0.2, () => this.vfx.impact(to, IMPACT[skill]));
    }
    if (skill === 'megiddo') {
      for (let i = 0; i < 3; i++) {
        const beam = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 1.7), makeFxMaterial(1, 0x7fe6ff, 0xffffff, i * 2.3));
        beam.position.set(targetX + (i - 1) * 0.14, 1.05, 0.08);
        this.scene.add(beam);
        this.skillFx.push({ mesh: beam, kind: 'megiddo', age: 0, maxAge: 0.42 });
      }
    } else if (skill === 'black_flame') {
      const orb = new THREE.Mesh(
        new THREE.PlaneGeometry(0.62, 0.9),
        new THREE.ShaderMaterial({
          uniforms: {
            uTime: { value: 0 },
            uOpacity: { value: 1 },
            uSeed: { value: Math.random() * 10 },
            uBase: { value: new THREE.Color(0x0b0716) },
            uHot: { value: new THREE.Color(0x8a4dff) }
          },
          vertexShader: FLAME_VERT,
          fragmentShader: FLAME_FRAG,
          transparent: true,
          depthWrite: false
        })
      );
      orb.position.set(targetX, targetY + 0.22, 0.14);
      this.scene.add(orb);
      this.skillFx.push({ mesh: orb, kind: 'flame', age: 0, maxAge: 0.55 });
    } else if (skill === 'steel_thread') {
      const len = Math.max(0.4, targetX - startX);
      const thread = new THREE.Mesh(new THREE.PlaneGeometry(len, 0.12), makeFxMaterial(2, 0xbfdcff, 0xffffff, 0));
      thread.position.set((startX + targetX) / 2, targetY, 0.12);
      this.scene.add(thread);
      this.skillFx.push({ mesh: thread, kind: 'thread', age: 0, maxAge: 0.35 });
    } else {
      const blade = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 0.8), makeFxMaterial(0, 0x4fc3ff, 0xe8fbff, 0));
      blade.position.set(startX, targetY, 0.12);
      this.scene.add(blade);
      this.skillFx.push({ mesh: blade, kind: 'blade', startX, targetX, age: 0, maxAge: 0.34 });
    }
    return [HIT_DELAY[skill] ?? 0.2];
  }

  finishBattle(won = true, silent = false) {
    if (!this.battle.active) return;
    this.battle.active = false;
    this.battle.hits.length = 0;
    this.battle.recoil = 0;
    this.monster.visible = false;
    this.monster.rotation.z = 0;
    if (won && !silent) {
      for (let i = 0; i < 6; i++) {
        const orb = new THREE.Mesh(
          new THREE.SphereGeometry(0.055, 10, 10),
          new THREE.MeshBasicMaterial({ color: i % 2 === 0 ? 0x9fe3ff : 0xffe49e, transparent: true, opacity: 0.95 })
        );
        orb.position.set(0.88 + (Math.random() - 0.5) * 0.25, 0.3 + Math.random() * 0.25, 0.1);
        this.scene.add(orb);
        this.battle.orbs.push({ mesh: orb, age: 0, maxAge: 0.55 + i * 0.06, sx: orb.position.x, sy: orb.position.y });
      }
      this._bounce(0.32, 2.2);
      this._camKick({ z: -1.0, y: -0.1 });
    }
  }

  _buildRing() {
    this.ringUniforms = {
      uTime: { value: 0 },
      uAlpha: { value: 0 },
      uLine: { value: 1 },
      uColor: { value: toColor('#6fd3ff') }
    };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.ringUniforms,
      vertexShader: RING_VERT,
      fragmentShader: RING_FRAG,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide
    });
    this.ring = new THREE.Mesh(new THREE.PlaneGeometry(3.0, 3.0), mat);
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.position.y = -0.5;
    this.ring.renderOrder = 0;
    this.scene.add(this.ring);
  }

  _buildAura() {
    const mat = new THREE.SpriteMaterial({
      map: makeGlowTexture(),
      transparent: true,
      opacity: 0,
      depthWrite: false
    });
    this.aura = new THREE.Sprite(mat);
    this.aura.scale.set(3.0, 3.0, 1);
    this.aura.position.set(0, 0.25, -0.6);
    this.aura.renderOrder = 0;
    this.scene.add(this.aura);
  }

  // -------------------------------------------------------------------------
  // Face
  // -------------------------------------------------------------------------
  _drawFace(t) {
    const ctx = this.faceCtx;
    const W = this.faceCanvas.width;
    const H = this.faceCanvas.height;
    ctx.clearRect(0, 0, W, H);

    const INK = 'rgba(30, 72, 128, 0.92)';
    const high = this.effort === 'high';

    // Eye tracking: the whole face drifts towards the cursor.
    let lookX = this.lookCurrent.x * 26;
    let lookY = -this.lookCurrent.y * 12;
    if (this.state === 'thinking') {
      const spd = high ? 7 : 2.6;
      lookX = Math.cos(t * spd) * 12;
      lookY = -5 + Math.sin(t * spd) * 4;
    }

    const cy = 96 + lookY;
    const lx = 93 + lookX;
    const rx = 227 + lookX;
    const blink = this.blinkAmount > 0 ? 1 - Math.sin(this.blinkAmount * Math.PI) * 0.65 : 1;

    const dash = (cx, cyy, half, tilt, bend, width) => {
      ctx.save();
      ctx.translate(cx, cyy);
      ctx.rotate(tilt);
      ctx.strokeStyle = INK;
      ctx.lineWidth = width;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-half, 0);
      ctx.quadraticCurveTo(0, bend, half, 0);
      ctx.stroke();
      ctx.restore();
    };

    // Always keep the EXACT same long, sleek Rimuru horizontal eye strokes!
    // Emotions are expressed purely via eyebrows & subtle expression lines (NO mouth!).
    let expression = this.state;
    if (this.state === 'idle') {
      if (this.sleeping) expression = 'sleep';
      else if (this.yawnAmt > 0.05) expression = 'yawn';
    }
    if (this.eatT >= 0 && this.state === 'idle') expression = 'eat';

    const eyeLen = 26 * blink; // Longer, sleeker Rimuru eye strokes
    const eyeY = expression === 'sleep' ? cy + 7 : cy;
    dash(lx, eyeY, eyeLen, 0.04, 1.5, 6);
    dash(rx, eyeY, eyeLen, -0.04, 1.5, 6);

    // Eyebrows / expression lines above the consistent long eyes
    const brow = (cx, y, half, tilt, curve = 0, w = 4.2) => {
      dash(cx, y, half, tilt, curve, w);
    };

    switch (expression) {
      case 'happy':
        // Relaxed upturned brows (cool satisfaction, no mouth)
        brow(lx, cy - 22, 16, -0.14, -5, 4);
        brow(rx, cy - 22, 16, 0.14, -5, 4);
        break;
      case 'excited':
        // Sharp confident battle-ready brows + sleek temple energy lines
        brow(lx, cy - 20, 18, 0.26, -3, 4.8);
        brow(rx, cy - 20, 18, -0.26, -3, 4.8);
        ctx.strokeStyle = INK;
        ctx.lineWidth = 3.5;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(rx + 38, cy - 26);
        ctx.lineTo(rx + 48, cy - 34);
        ctx.moveTo(rx + 42, cy - 14);
        ctx.lineTo(rx + 52, cy - 16);
        ctx.stroke();
        break;
      case 'thinking': {
        // Focused inward-slanted brows (steeper & stronger on High Effort)
        const tilt = high ? 0.36 : 0.22;
        brow(lx, cy - (high ? 18 : 20), 19, tilt, 1, high ? 5.2 : 4.2);
        brow(rx, cy - (high ? 18 : 20), 19, -tilt, 1, high ? 5.2 : 4.2);
        break;
      }
      case 'confused':
        // Asymmetric raised right brow
        brow(lx, cy - 19, 16, 0.06, 0, 4.2);
        brow(rx, cy - 28, 17, -0.26, -5, 4.2);
        break;
      case 'error':
        // Heavy stressed furrowed brows + subtle cross-tick on temple
        brow(lx, cy - 18, 17, -0.28, 4, 4.5);
        brow(rx, cy - 18, 17, 0.28, 4, 4.5);
        ctx.strokeStyle = INK;
        ctx.lineWidth = 3.5;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(rx + 36, cy - 28);
        ctx.lineTo(rx + 46, cy - 18);
        ctx.moveTo(rx + 46, cy - 28);
        ctx.lineTo(rx + 36, cy - 18);
        ctx.stroke();
        break;
      case 'dragging':
        // Slightly raised alert brows
        brow(lx, cy - 25, 15, -0.18, -3, 4);
        brow(rx, cy - 25, 15, 0.18, -3, 4);
        break;
      case 'yawn':
      case 'sleep':
        // Soft relaxed brows
        brow(lx, eyeY - 20, 15, -0.1, 3, 3.6);
        brow(rx, eyeY - 20, 15, 0.1, 3, 3.6);
        break;
      default:
        // Idle & eat: clean iconic Rimuru long horizontal eyes with no clutter
        break;
    }

    // Reading glasses while working in Ask mode.
    if (this.state === 'thinking' && this.mode === 'ask') {
      ctx.strokeStyle = INK;
      ctx.lineWidth = 4.5;
      for (const ex of [lx, rx]) {
        ctx.beginPath();
        ctx.arc(ex, cy, 27, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.moveTo(lx + 27, cy - 2);
      ctx.lineTo(rx - 27, cy - 2);
      ctx.stroke();
    }

    this.faceTexture.needsUpdate = true;
  }

  // -------------------------------------------------------------------------
  // Public API
  // -------------------------------------------------------------------------
  // Remembers Ask vs Edit mode.
  setMode(mode) {
    this.mode = mode === 'ask' ? 'ask' : 'edit';
  }

  // Swallow a file, herb, or grass tuft: mouth opens, gulp, body bulges.
  eat(particle = 'file') {
    this._poke();
    this.eatT = 0;
    this.eatGulped = false;
    this.rippleAmp = Math.max(this.rippleAmp, 0.75);
    if (particle) this.emitParticles(particle, particle === 'file' ? 1 : 3);
  }

  setSpeaking(speaking) {
    this.isSpeaking = Boolean(speaking);
  }

  updateCursor(normX, normY) {
    // Any real mouse movement, anywhere on screen, counts as the user being here.
    if (Math.abs(normX - this.rawCursor.x) + Math.abs(normY - this.rawCursor.y) > 0.004) {
      this.cursorStill = 0;
      this._poke();
    }
    this.rawCursor.set(normX, normY);
    this.lookTarget.set(THREE.MathUtils.clamp(normX, -1, 1), THREE.MathUtils.clamp(normY, -1, 1));
  }

  // Resets the nap timer and wakes the slime up with a little start.
  _poke() {
    this.idleFor = 0;
    if (this.sleeping) {
      this.sleeping = false;
      this._bounce(0.32, 1.6);
      this.emitParticles('exclaim', 1);
    }
  }

  _bounce(strength, hop) {
    this.squashVel -= strength * 12;
    this.rippleAmp = Math.max(this.rippleAmp, Math.min(1, strength * 2.2));
    if (hop > 0) this.hopVel = Math.max(this.hopVel, Math.min(hop, 3.4));
  }

  _startFidget(forced) {
    const pool = ['stretch', 'bubbles', 'magic', 'wiggle', 'peek', 'hop2', 'sneeze'];
    if (this.cursorStill > 2.5) pool.push('look', 'look');
    if (this.idleFor > 20) pool.push('yawn', 'yawn');
    if (this.meadowEnabled && !this.battle.active && this.idleSkills.length) pool.push('practice', 'practice');
    let type = forced || pool[Math.floor(Math.random() * pool.length)];
    if (!forced && this.forcePractice && pool.includes('practice')) type = 'practice';
    if (type === 'practice') {
      this.forcePractice = false;
      if (!this._startPractice()) type = 'wiggle';
      else return;
    }
    if (type === 'magic') {
      this.castIdleMagic();
      return;
    }
    const dur =
      { look: 2.6, stretch: 1.6, yawn: 2.2, bubbles: 0.2, wiggle: 1.4, peek: 3.0, hop2: 1.3, sneeze: 1.7 }[type] ?? 1.5;
    this.fidget = { type, age: 0, dur, flag: false, flag2: false };
    if (type === 'bubbles') this.emitParticles('bubbles', 3);
  }

  setDragVelocity(vx, vy) {
    this.dragTiltTarget.set(
      THREE.MathUtils.clamp(vx * 0.025, -0.38, 0.38),
      THREE.MathUtils.clamp(vy * 0.02, -0.25, 0.25)
    );
  }

  triggerBounce(strength = 0.28, hop = 0.0) {
    this._poke();
    this._bounce(strength, hop);
  }

  setState(newState, { effort = this.effort, effect = null, duration = 0 } = {}) {
    this._poke();
    this.fidget = null;
    if (this.practice && newState !== 'idle') this._endPractice();
    this.state = newState;
    this.effort = effort;
    this.stateTimer = duration;

    if (newState === 'happy') {
      this.triggerBounce(0.3, 2.6);
      this._camKick({ z: -0.55, roll: 0.02 });
      this.emitParticles(effect || 'sparkles', 7);
    } else if (newState === 'excited') {
      this.triggerBounce(0.42, 3.2);
      this._camKick({ z: -0.9, shake: 0.35 });
      this.emitParticles(effect || 'exclaim', 5);
      this.runePulse = 1;
    } else if (newState === 'error') {
      this.squashVel -= 7;
      this._camKick({ y: -0.18, shake: 0.8, roll: -0.04 });
    } else if (newState === 'confused') {
      this.triggerBounce(0.2, 1.2);
      this.emitParticles(effect || 'question', 1);
    } else if (newState === 'dragging') {
      this.triggerBounce(0.22, 0);
    } else if (newState === 'thinking') {
      this.runePulse = 1;
    } else if (effect && effect !== 'none') {
      this.emitParticles(effect, 4);
    }
  }

  emitParticles(type = 'sparkles', count = 6) {
    if (!type || type === 'none') return;

    if (type === 'runes') {
      this.runePulse = 1;
      return;
    }

    const sprite = this.sprites[type];
    if (!sprite) return;
    if (this.particles.length > 48) return;

    const isSign = type === 'exclaim' || type === 'question';

    for (let i = 0; i < count; i++) {
      const mat = new THREE.SpriteMaterial({ map: sprite.tex, transparent: true, depthTest: false });
      const s = new THREE.Sprite(mat);

      let size = 0.034 * sprite.pixels;
      let x;
      let y;
      let vx;
      let vy;
      let maxAge;
      let gravity;

      if (type === 'zzz') {
        size = 0.04 * sprite.pixels * (0.8 + Math.random() * 0.4);
        x = 0.42 + Math.random() * 0.12;
        y = 0.85;
        vx = 0.16;
        vy = 0.2;
        maxAge = 2.4;
        gravity = 0;
      } else if (type === 'file') {
        // A file flying into the mouth.
        size = 0.05 * sprite.pixels;
        x = 1.1;
        y = 1.05;
        vx = -2.4;
        vy = -1.55;
        maxAge = 0.46;
        gravity = 0;
      } else if (isSign) {
        size = 0.05 * sprite.pixels;
        x = (Math.random() - 0.5) * 0.2;
        y = 1.15;
        vx = 0;
        vy = 0.25;
        maxAge = 1.5;
        gravity = 0;
      } else {
        const ang = Math.PI * (0.12 + Math.random() * 0.76);
        const r = 0.7 + Math.random() * 0.5;
        x = Math.cos(ang) * r;
        y = 0.1 + Math.sin(ang) * r * 0.75;
        vx = Math.cos(ang) * (0.15 + Math.random() * 0.3);
        vy = 0.25 + Math.random() * 0.45;
        maxAge = 0.9 + Math.random() * 0.7;
        gravity = type === 'bubbles' ? 0.05 : -0.18;
        size *= 0.8 + Math.random() * 0.5;
      }

      s.position.set(x + this.strollX, y, 0.8);
      s.scale.set(size * sprite.aspect, size, 1);
      s.renderOrder = 6;
      this.scene.add(s);
      this.particles.push({
        sprite: s,
        vx,
        vy,
        gravity,
        age: 0,
        maxAge,
        baseW: size * sprite.aspect,
        baseH: size,
        sign: isSign
      });
    }
  }

  _targetPalette() {
    if (this.state === 'thinking') return PALETTES[`thinking_${this.effort}`] || PALETTES.thinking_medium;
    if (this.state === 'idle' && this.sleeping) return PALETTES.sleeping;
    return PALETTES[this.state] || PALETTES.idle;
  }

  // -------------------------------------------------------------------------
  // Frame loop
  // -------------------------------------------------------------------------
  _animate() {
    this.animFrameId = requestAnimationFrame(this._animate);
    const dt = Math.min(this.clock.getDelta(), 0.05);
    const t = this.clock.elapsedTime;
    const high = this.effort === 'high';

    if (this.stateTimer > 0) {
      this.stateTimer -= dt;
      if (this.stateTimer <= 0 && !['dragging', 'thinking'].includes(this.state)) {
        // Pulling itself back together after a failure.
        if (this.state === 'error') this._bounce(0.3, 1.4);
        this.state = 'idle';
      }
    }

    // Idle life -------------------------------------------------------------
    let eatOpen = 0;
    if (this.eatT >= 0) {
      this.eatT += dt;
      const e = this.eatT;
      eatOpen = e < 0.45 ? Math.min(1, e / 0.3) : Math.max(0, 1 - (e - 0.45) / 0.28);
      if (e >= 0.45 && !this.eatGulped) {
        this.eatGulped = true;
        this.squashVel += 2.6;
      }
      if (e > 1.4) this.eatT = -1;
    }
    this.eatOpen = eatOpen;
    const idleish = this.state === 'idle' && !this.isSpeaking && this.eatT < 0;
    this.cursorStill += dt;
    if (idleish) {
      this.idleFor += dt;
      if (!this.sleeping && this.idleFor > SLEEP_AFTER) {
        this.sleeping = true;
        this.fidget = null;
        this.ambientAccum = 0;
      }
    } else {
      this.idleFor = 0;
      this.sleeping = false;
      this.fidget = null;
    }

    if (idleish && !this.sleeping) {
      if (this.fidget) {
        this.fidget.age += dt;
        if (this.fidget.age >= this.fidget.dur) this.fidget = null;
      } else if ((this.fidgetTimer -= dt) <= 0) {
        this._startFidget();
        this.fidgetTimer = 7 + Math.random() * 7;
      }
    }

    const fid = this.fidget;
    const fp = fid ? fid.age / fid.dur : 0;
    const env = fid ? Math.sin(Math.PI * Math.min(1, fp)) : 0;
    if (fid) {
      if (fid.type === 'hop2') {
        if (!fid.flag && this.hopY === 0) {
          fid.flag = true;
          this.hopVel = 2.3;
          this.squashVel += 3;
        } else if (fid.flag && !fid.flag2 && fid.age > 0.62 && this.hopY === 0) {
          fid.flag2 = true;
          this.hopVel = 2.7;
          this.squashVel += 3.4;
          this.emitParticles('sparkles', 2);
        }
      } else if (fid.type === 'wiggle') {
        this.squashVel += Math.sin(fid.age * 34) * 0.35;
        this.rippleAmp = Math.max(this.rippleAmp, 0.45 * env);
        if (!fid.flag) {
          fid.flag = true;
          this.emitParticles('sparkles', 2);
        }
      } else if (fid.type === 'sneeze' && !fid.flag && fp > 0.55) {
        fid.flag = true;
        this.emitParticles('bubbles', 6);
        this.emitParticles('exclaim', 1);
        this._bounce(0.55, 0.9);
        this.rippleAmp = 1;
        this._camKick({ z: 0.2, shake: 0.2 });
      }
    }
    this._updatePractice(dt, t);
    this.yawnAmt = fid?.type === 'yawn' ? env : Math.max(0, this.yawnAmt - dt * 4);

    // Colours ---------------------------------------------------------------
    const p = this._targetPalette();
    const k = Math.min(1, dt * 5);
    this.uniforms.uTop.value.lerp(toColor(p.top), k);
    this.uniforms.uBottom.value.lerp(toColor(p.bottom), k);
    this.uniforms.uDeep.value.lerp(toColor(p.deep), k);
    this.uniforms.uGlow.value.lerp(toColor(p.glow), k);

    let glow = p.glowAmt;
    if (this.foodFx) {
      const fx = this.foodFx;
      fx.t -= dt;
      this.uniforms.uGlow.value.lerp(toColor(fx.color), Math.min(1, dt * 8));
      glow = Math.max(glow, fx.amt * Math.max(0, fx.t / fx.dur));
      if (fx.t <= 0) this.foodFx = null;
    }
    let auraTarget = 0;
    let ringTarget = 0;
    if (this.state === 'thinking') {
      const pulse = high ? 0.22 : this.effort === 'medium' ? 0.08 : 0.03;
      glow += Math.sin(t * (high ? 12 : 5)) * pulse;
      auraTarget = high ? 0.55 + Math.sin(t * 12) * 0.15 : this.effort === 'medium' ? 0.12 : 0;
      ringTarget = high ? 0.95 : this.effort === 'medium' ? 0.55 : 0.3;
    } else if (this.state === 'excited') {
      auraTarget = 0.25;
      ringTarget = 0.55;
    }
    if (this.cosmetics.magicRing && this.state === 'idle' && !this.sleeping) {
      ringTarget = Math.max(ringTarget, 0.34);
    }
    if (this.cosmetics.prism && this.state === 'idle' && !this.sleeping) {
      glow = Math.max(glow, 0.14 + Math.sin(t * 2.4) * 0.04);
    }
    if (this.magicShowT >= 0) {
      ringTarget = Math.max(ringTarget, 0.85);
      auraTarget = Math.max(auraTarget, 0.32);
      glow = Math.max(glow, 0.26);
    }
    ringTarget = Math.max(ringTarget, this.runePulse * 0.8);
    this.runePulse = Math.max(0, this.runePulse - dt * 0.7);

    // Soft-body spring-damper inertia lag (upper gel trails motion & wobbles on stop)
    const velX = (this.strollX - this.prevStrollX) / Math.max(dt, 0.008);
    const velY = (this.hopY - this.prevHopY) / Math.max(dt, 0.008);
    this.prevStrollX = this.strollX;
    this.prevHopY = this.hopY;
    const targetInX = THREE.MathUtils.clamp(-velX * 0.26 - this.dragTilt.x * 1.1, -0.65, 0.65);
    const targetInY = THREE.MathUtils.clamp(-velY * 0.14, -0.55, 0.55);
    this.inertiaVel.x += (targetInX - this.inertia.x) * 115 * dt;
    this.inertiaVel.y += (targetInY - this.inertia.y) * 115 * dt;
    const damp = Math.exp(-7.8 * dt);
    this.inertiaVel.multiplyScalar(damp);
    this.inertia.x += this.inertiaVel.x * dt;
    this.inertia.y += this.inertiaVel.y * dt;
    this.rippleAmp = Math.max(0, this.rippleAmp - dt * 1.9);

    const set = (m, key, v) => {
      m.material.uniforms[key].value = v;
    };
    for (const mesh of [this.backMesh, this.frontMesh]) {
      mesh.material.uniforms.uTop.value.copy(this.uniforms.uTop.value);
      mesh.material.uniforms.uBottom.value.copy(this.uniforms.uBottom.value);
      mesh.material.uniforms.uDeep.value.copy(this.uniforms.uDeep.value);
      mesh.material.uniforms.uGlow.value.copy(this.uniforms.uGlow.value);
      set(mesh, 'uGlowAmt', Math.max(0, glow));
      set(mesh, 'uCrawlPhase', this.crawlPhase);
      set(mesh, 'uCrawlAmt', this.crawlAmt);
      set(mesh, 'uCrawlDir', this.crawlDir);
      mesh.material.uniforms.uInertia.value.copy(this.inertia);
      set(mesh, 'uRipple', this.rippleAmp);
      set(mesh, 'uTime', t);
    }
    this.aura.material.opacity += (auraTarget - this.aura.material.opacity) * Math.min(1, dt * 6);
    // Slow turning rays + gentle breathing keep the glow alive.
    this.aura.material.rotation = t * 0.25;
    this.aura.scale.setScalar(3.0 * (1 + Math.sin(t * 1.6) * 0.04));
    this.ringUniforms.uAlpha.value += (ringTarget - this.ringUniforms.uAlpha.value) * Math.min(1, dt * 5);
    this.ringUniforms.uTime.value = t;
    this.ringUniforms.uColor.value.set(high && this.state === 'thinking' ? '#ffcf6a' : '#6fd3ff');

    // Squash & stretch: stay calm/poised when still, bouncy jello ONLY when moving or reacting
    let rest = 1.0 + Math.sin(t * 1.4) * 0.008;
    if (this.isSpeaking) rest += Math.sin(t * 15) * 0.025;
    if (this.state === 'dragging') rest = 1.12 + Math.sin(t * 10) * 0.03;
    else if (this.state === 'thinking') {
      const f = high ? 14 : this.effort === 'medium' ? 7 : 3.5;
      const a = high ? 0.065 : this.effort === 'medium' ? 0.035 : 0.018;
      rest = 1.0 + Math.sin(t * f) * a;
    } else if (this.state === 'excited') rest = 1.0 + Math.sin(t * 11) * 0.07;
    else if (this.state === 'error') rest = 0.58 + Math.sin(t * 3) * 0.01;
    else if (this.eatT >= 0) rest = this.eatT < 0.45 ? 1.0 : 1.0 + 0.14 * Math.max(0, 1 - (this.eatT - 0.45) / 0.9);
    else if (this.sleeping) rest = 1.0 + Math.sin(t * 1.2) * 0.03 - 0.03;
    else if (fid?.type === 'stretch') rest = 1.0 + env * 0.13;
    else if (fid?.type === 'yawn') rest = 1.0 + env * 0.06;
    else if (fid?.type === 'sneeze') rest = fp < 0.55 ? 1.0 + (fp / 0.55) * 0.14 : 1.0 - env * 0.05;
    if (this.crawlAmt > 0.02) {
      // Distinct bouncy jello squash & stretch while inching forward
      rest = 1.0 - Math.sin(this.crawlPhase) * 0.15 * this.crawlAmt;
    }

    if (this.hopY > 0.004 && this.state !== 'dragging') {
      // Stretch along the travel direction while moving fast, rounder at the apex.
      rest += THREE.MathUtils.clamp(Math.abs(this.hopVel), 0, 3.2) * 0.035;
    }
    if (this.hopWindup > 0) rest = 0.8; // crouch before the jump (anticipation)
    if (this.battle.active && this.battle.castTimer > 0 && this.battle.castTimer < 0.16 && !this.battle.charged) {
      this.battle.charged = true;
      this.squashVel -= 2.6; // gather power just before casting
    }

    this.squashVel += (rest - this.squashY) * 140 * dt;
    this.squashVel *= Math.exp(-10.5 * dt);
    this.squashY += this.squashVel * dt;
    const sy = THREE.MathUtils.clamp(this.squashY, this.state === 'error' ? 0.42 : 0.72, 1.2);
    const sxz = 1 / Math.sqrt(sy);

    if (this.hopY > 0 || this.hopVel !== 0) {
      this.hopVel -= 13.5 * dt;
      this.hopY += this.hopVel * dt;
      if (this.hopY <= 0) {
        this.hopY = 0;
        if (Math.abs(this.hopVel) > 1.1) {
          this.squashVel -= Math.abs(this.hopVel) * 2.0;
          this.rippleAmp = Math.max(this.rippleAmp, Math.min(0.7, Math.abs(this.hopVel) * 0.18));
        }
        this.hopVel = 0;
      }
    }
    if (this.state === 'excited' && this.hopY === 0 && Math.sin(t * 7) > 0.88) this.hopVel = 2.2;

    // Battle: shrink toward BATTLE_SLIME_SCALE so the monsters read as large.
    this.sizeMul += ((this.battle.active ? BATTLE_SLIME_SCALE : 1) - this.sizeMul) * Math.min(1, dt * 4);
    // Intro: forest + monster pop in, slime materialises inside the warp column.
    let warpXZ = 1;
    let warpY = 1;
    if (this.intro && this.battle.active) {
      const it = (this.intro.t += dt);
      this.introW.forest = easeOutBack(it / INTRO_FOREST);
      this.introW.monster = easeOutBack((it - INTRO_MONSTER_DELAY) / INTRO_MONSTER);
      const w = easeOutCubic((it - INTRO_SLIME_DELAY) / INTRO_SLIME);
      warpXZ = Math.max(0.001, w);
      warpY = THREE.MathUtils.lerp(2.6, 1, w);
      if (!this.warpSparked && it >= INTRO_SLIME_DELAY) {
        this.warpSparked = true;
        this.emitParticles('sparkles', 12);
      }
      if (it >= INTRO_TOTAL) {
        this.intro = null;
        this.introW = { forest: 1, monster: 1 };
      }
    } else if (!this.battle.active) {
      this.intro = null;
    }
    this.slimeRoot.scale.set(sxz * this.sizeMul * warpXZ, sy * this.sizeMul * warpY, sxz * this.sizeMul * warpXZ);
    if (this.warp) {
      const it = this.intro?.t ?? 99;
      const u = (it - INTRO_SLIME_DELAY + 0.2) / 0.95;
      const on = this.battle.active && u > 0 && u < 1;
      this.warp.visible = on;
      if (on) {
        const pulse = Math.sin(Math.PI * u);
        this.warp.material.uniforms.uOpacity.value = Math.pow(pulse, 0.7) * 1.1;
        this.warp.material.uniforms.uTime.value = it;
        const r = 0.25 + 0.75 * (1 - u) + 0.25 * pulse;
        this.warp.scale.set(r * (this.sizeMul / BATTLE_SLIME_SCALE), 1, r * (this.sizeMul / BATTLE_SLIME_SCALE));
        this.warp.position.set(this.strollX, (this.groundSlimeY ?? 0) + 0.85, 0);
      }
    }

    // Special Idle Magic Practice animation (levitate -> arcane burst -> land)
    let magicLift = 0;
    if (this.magicShowT >= 0) {
      const prevM = this.magicShowT;
      this.magicShowT += dt;
      magicLift = Math.sin(Math.min(1, this.magicShowT / 2.2) * Math.PI) * 0.38;
      if (prevM < 1.0 && this.magicShowT >= 1.0) {
        this._camKick({ z: 0.9, shake: 0.9, roll: 0.03 }); // arcane burst: recoil back
        this.emitParticles(this.cosmetics.darkAura ? 'lightning' : 'stars', 6);
        this.rippleAmp = 0.9;
        this.squashVel -= 4.5;
      }
      if (this.magicShowT >= 2.2) {
        this.magicShowT = -1;
        this.squashVel -= 4.0;
        this.rippleAmp = 0.65;
      }
    }
    const casting = this.magicShowT >= 0;
    const floatLift = (this.state === 'dragging' ? 0.16 : 0) + magicLift;
    const fade = (cur, on, rate = 7) => cur + ((on ? 1 : 0) - cur) * Math.min(1, dt * rate);

    // Props & cosmetics worn by Mochi ----------------------------------------
    // Worn items are loosely attached: they lag behind the gel's squash and sway
    // with its inertia (damped spring kicked by the body).
    this.accVel += (-this.accY * 230 - this.accVel * 12 - this.squashVel * 16) * dt;
    this.accY = THREE.MathUtils.clamp(this.accY + this.accVel * dt, -0.09, 0.09);
    const swayZ = THREE.MathUtils.clamp(-this.inertia.x * 0.55, -0.35, 0.35);
    const swayX = THREE.MathUtils.clamp(this.inertia.y * 0.4, -0.25, 0.25);

    if (this.halo) {
      this.haloAmt = fade(this.haloAmt, Boolean(this.cosmetics.halo));
      this.halo.visible = this.haloAmt > 0.03;
      if (this.halo.visible) {
        const spin = this.sleeping ? 0.35 : 0.9 + (this.state === 'thinking' ? (high ? 2.2 : 0.8) : 0);
        this.haloAngle += dt * spin;
        this.halo.position.y = 1.18 + Math.sin(t * 2.5) * 0.04 + this.accY * 1.8;
        this.halo.rotation.x = swayX * 1.5 + Math.sin(t * 1.7) * 0.05;
        this.halo.rotation.z = swayZ * 1.5 + Math.cos(t * 1.3) * 0.05;
        this.halo.rotation.y = this.haloAngle;
        const hs = this.haloAmt * (this.sleeping ? 0.92 : 1);
        this.halo.scale.set(hs / sxz, hs / sy, hs / sxz);
        this.halo.children[0].material.opacity = 0.84 + Math.sin(t * 3) * 0.06;
        this.halo.children[1].material.opacity = 0.76 + Math.sin(t * 3 + 1.4) * 0.07;
        this.haloShards.forEach((shard, i) => {
          shard.rotation.y += dt * 3;
          shard.position.y = Math.sin(t * 2.2 + i * 1.7) * 0.05;
          shard.material.opacity = 0.65 + 0.3 * Math.sin(t * 3 + i * 1.7);
        });
      }
    }
    if (this.darkAura) {
      this.auraAmt = fade(this.auraAmt, Boolean(this.cosmetics.darkAura), 4);
      this.darkAura.visible = this.auraAmt > 0.02;
      if (this.darkAura.visible) {
        // The flames flare up when Mochi works hard or casts.
        this.auraT += dt * (1 + (this.state === 'thinking' ? (high ? 1.2 : 0.4) : 0) + (casting ? 0.8 : 0));
        const at = this.auraT;
        this.darkAura.position.set(this.strollX - this.inertia.x * 0.25, this.hopY * 0.5 + floatLift, 0);
        for (const w of this.darkWisps) {
          const a = w.userData.angle + at * 0.85;
          const rise = (at * w.userData.speed + w.userData.phase) % 1.0;
          w.position.set(
            Math.cos(a) * w.userData.rad * (1 - rise * 0.28),
            -0.05 + rise * 1.15,
            Math.sin(a) * w.userData.rad * 0.55 - 0.15
          );
          // Flames flicker and lean with the body's motion.
          w.rotation.z = Math.sin(at * 3 + w.userData.phase) * 0.18 + swayZ * 0.8 * rise;
          w.scale.set(1 - rise * 0.55, 0.7 + Math.sin(rise * Math.PI) * 0.7, 1 - rise * 0.55);
          w.material.uniforms.uOpacity.value = Math.sin(rise * Math.PI) * 0.9 * this.auraAmt;
          w.material.uniforms.uTime.value = at;
        }
      }
    }
    if (this.manaOrbs) {
      this.orbAmt = fade(this.orbAmt, Boolean(this.cosmetics.magicRing) || casting, 5);
      this.manaOrbs.visible = this.orbAmt > 0.02;
      if (this.manaOrbs.visible) {
        // Speed/radius ease between calm and casting; the angle is integrated so
        // the orbs never teleport when the speed changes.
        const fastTarget = casting ? 3.8 : this.sleeping ? 0.7 : 1.3;
        this.orbFast += (fastTarget - this.orbFast) * Math.min(1, dt * 3);
        this.orbRad += ((casting ? 1.12 : 0.98) - this.orbRad) * Math.min(1, dt * 3);
        this.orbAngle += this.orbFast * dt;
        this.manaOrbs.position.set(
          this.strollX - this.inertia.x * 0.3,
          0.35 + this.hopY * 0.6 + floatLift + this.accY * 0.8,
          0
        );
        for (const orb of this.manaOrbList) {
          const a = this.orbAngle + orb.userData.offset;
          orb.position.set(Math.cos(a) * this.orbRad, Math.sin(a * 2) * 0.16, Math.sin(a) * this.orbRad * 0.55);
          orb.scale.setScalar(this.orbAmt * (0.92 + 0.14 * Math.sin(t * 4 + orb.userData.offset * 3)));
          orb.rotation.y = t * 2.4;
          orb.rotation.x = t * 1.6;
        }
      }
    }
    if (this.crown) {
      this.crownAmt = fade(this.crownAmt, Boolean(this.cosmetics.crown), 9);
      this.crown.visible = this.crownAmt > 0.03;
      if (this.crown.visible) {
        const cs = this.crownAmt;
        this.crown.scale.set(cs / sxz, cs / sy, cs / sxz);
        this.crown.position.y = 0.94 + this.accY * 1.3;
        this.crown.rotation.set(0.08 + swayX * 1.2, 0, swayZ * 1.2);
      }
    }

    if (!(this.state === 'idle' && !this.sleeping && !this.battle.active && this.meadowEnabled)) {
      this.hopWindup = 0; // never stay crouched when the stroll logic is not running
    }

    // Meadow sway, grass-eating tufts, Hipokute herb & idle strolling --------
    if (this.meadow) {
      this.meadow.visible = this.meadowEnabled;
      if (this.meadowEnabled) {
        if (this.meadowBackdrop) {
          this.meadowBackdrop.rotation.z = Math.sin(t * 1.3) * 0.015;
        }
        // Regrow any nibbled grass tufts smoothly
        for (const tuft of this.edibleTufts || []) {
          if (tuft.userData.regrow < 1) {
            tuft.userData.regrow = Math.min(1, tuft.userData.regrow + dt * 0.12);
          }
          const s = 0.22 + tuft.userData.regrow * 0.78;
          tuft.scale.set(1, s, 1);
          tuft.position.y = 0.22 * s;
          tuft.rotation.z = Math.sin(t * 2.0 + tuft.userData.phase) * 0.06;
        }
        if (this.state === 'idle' && !this.sleeping && !this.battle.active) {
          this.herbTimer -= dt;
          if (!this.herbVisible && !this.practice && this.herbTimer <= 0) {
            const r = Math.random();
            this._spawnFood(this.pendingFood || (r < 0.5 ? 'herb' : r < 0.78 ? 'berry' : 'mushroom'));
          }
          if (this.herbVisible) {
            this.herb.scale.setScalar((this.herb.userData.base ?? 1) * (1 + Math.sin(t * 4) * 0.07));
            if (this.foodKind === 'crystal') {
              this.herb.position.y = 0.1 + Math.sin(t * 3) * 0.05;
              if (this.herb.userData.spin) this.herb.userData.spin.rotation.y = t * 2.2;
            } else {
              this.herb.position.y = 0.02;
            }
          }
          this.strollTimer -= dt;
          if (!this.herbVisible && !this.practice && this.strollTimer <= 0) {
            // 55% chance to ooze over and munch a fresh grass tuft, 45% free stroll
            const readyTufts = (this.edibleTufts || []).filter((tf) => tf.userData.regrow > 0.92);
            if (readyTufts.length && Math.random() < 0.55) {
              this.grazingTuft = readyTufts[Math.floor(Math.random() * readyTufts.length)];
              this.strollTarget = THREE.MathUtils.clamp(this.grazingTuft.userData.x * 0.65, -0.76, 0.76);
            } else {
              this.grazingTuft = null;
              this.strollTarget = (Math.random() - 0.5) * 1.25;
            }
            this.strollTimer = 3.8 + Math.random() * 4.2;
          }
          const dx = this.strollTarget - this.strollX;
          const wantsHop = Math.abs(dx) > 0.04 && this.magicShowT < 0;
          this.hopCooldown = Math.max(0, this.hopCooldown - dt);
          this.crawlAmt = Math.max(0, this.crawlAmt - dt * 6);
          if (this.hopWindup > 0) {
            this.hopWindup -= dt;
            if (this.hopWindup <= 0) {
              this.hopWindup = 0;
              if (wantsHop) {
                // Release the crouch: stretch upward and launch.
                this.hopVel = 2.1;
                this.squashVel += 3.4;
                this.rippleAmp = Math.max(this.rippleAmp, 0.45);
                this.hopCooldown = 0.36;
              }
            }
          }
          if (wantsHop) {
            // Crisp elastic slime hopping (moves along X while airborne!)
            this.crawlDir = Math.sign(dx);
            if (this.hopY === 0 && this.hopVel === 0 && this.hopCooldown <= 0 && this.hopWindup <= 0) {
              this.hopWindup = 0.14; // crouch first, then jump
              this.rippleAmp = Math.max(this.rippleAmp, 0.3);
            }
            if (this.hopY > 0.01) {
              this.strollX += this.crawlDir * Math.min(Math.abs(dx), dt * 0.95);
            }
          } else {
            if (this.magicShowT >= 0) {
              // Hovering mid-spell: no snacking.
            } else if (this.herbVisible && Math.abs(this.strollX - this.herbX * 0.68) < 0.1) {
              const eaten = this.foodKind;
              this.herbVisible = false;
              this.herb.visible = false;
              this.herbTimer = 28 + Math.random() * 18;
              this._eatFood(eaten);
            } else if (this.grazingTuft && this.grazingTuft.userData.regrow > 0.9) {
              this.grazingTuft.userData.regrow = 0.05;
              this.grazingTuft = null;
              this.eat('grass');
            }
          }
        } else {
          this.grazingTuft = null;
          const goalX = this.battle.active ? SLIME_BATTLE_X : 0;
          const dx = goalX - this.strollX;
          if (Math.abs(dx) > 0.03) {
            this.crawlDir = Math.sign(dx);
            this.crawlPhase += dt * 9.0;
            this.crawlAmt += (0.85 - this.crawlAmt) * Math.min(1, dt * 8);
          } else {
            this.crawlAmt = Math.max(0, this.crawlAmt - dt * 6);
          }
          this.strollX += dx * Math.min(1, dt * 5);
        }
      } else {
        const goalX = this.battle.active ? SLIME_BATTLE_X : 0;
        this.crawlAmt = Math.max(0, this.crawlAmt - dt * 6);
        this.strollX += (goalX - this.strollX) * Math.min(1, dt * 5);
      }
    }

    if (this.forest) {
      this.forest.visible = this.battle.active && this.monster.visible;
      this.forest.scale.setScalar(Math.max(0.001, this.introW.forest));
    }
    // 3D RPG Battle animation (Swee minion / animated Dragon boss + hit recoil)
    if (this.battle.active && this.monster.visible) {
      // The .glb models arrive asynchronously, so their joints are read each frame.
      const bounce = this.battle.recoil;
      // They stay put, facing the slime; a skill hit makes them flinch back and shake.
      const gY = this.groundY ?? 0;
      const active = this.monsters[this.monsterId];
      this.monster.position.y = gY;
      this.monster.rotation.z = -bounce * 0.22; // lean away from the slime (+x)
      const u = active?.userData || {};
      if (u.mixer) {
        u.mixer.timeScale = 0.4 + bounce * 1.6; // calm breathing, thrashes when hurt
        u.mixer.update(dt);
      } else if (u.body) {
        const breathe = Math.sin(t * 2.2) * 0.02;
        u.body.scale.set(1 + breathe + bounce * 0.1, 1 - breathe - bounce * 0.16, 1 + breathe + bounce * 0.1);
        u.body.rotation.z = Math.sin(t * 40) * 0.08 * bounce;
      }
      for (let i = this.battle.hits.length - 1; i >= 0; i--) {
        this.battle.hits[i] -= dt;
        if (this.battle.hits[i] <= 0) {
          this.battle.hits.splice(i, 1);
          this.battle.hitFlash = 0.25;
          this.battle.recoil = 1;
          this._camKick({ z: -0.55, x: 0.35, shake: 0.7 });
        }
      }
      this.battle.castTimer -= dt;
      if (this.battle.castTimer <= 0) {
        const sk = this._pickSkill();
        this._spawnSkillFx(sk);
        const slow = sk === 'black_hole' ? 1.6 : sk === 'ice_shards' || sk === 'lightning' ? 0.5 : 0;
        this.battle.castTimer = (this.effort === 'high' ? 1.15 : 1.75) + slow;
      }
      const mats = active?.userData?.materials || [];
      // Knock-back + squash on impact, then it settles back.
      const rc = this.battle.recoil;
      this.battle.recoil = Math.max(0, rc - dt * 3.2);
      const bs = this.battle.baseScale;
      const mi = Math.max(0.001, this.introW.monster);
      this.monster.scale.set(bs * mi * (1 + rc * 0.05), bs * mi * (1 - rc * 0.08), bs * mi * (1 + rc * 0.05));
      if (this.battle.hitFlash > 0) {
        this.battle.hitFlash = Math.max(0, this.battle.hitFlash - dt);
        this.monster.position.x =
          (this.monsterX ?? MONSTER_X) + rc * 0.1 + Math.sin(this.battle.hitFlash * 55) * 0.05 * rc;
        const flashOn = this.battle.hitFlash > 0.12;
        for (const m of mats) m.emissive?.setHex(flashOn ? 0x662222 : 0x000000);
      } else {
        this.monster.position.x = (this.monsterX ?? MONSTER_X) + rc * 0.1;
        for (const m of mats) m.emissive?.setHex(0x000000);
      }
    }
    for (let i = this.skillFx.length - 1; i >= 0; i--) {
      const fx = this.skillFx[i];
      fx.age += dt;
      // Skills burst out of the gel, so they must draw over the slime body.
      fx.mesh.renderOrder = 5;
      const p = fx.age / fx.maxAge;
      if (p >= 1) {
        this.scene.remove(fx.mesh);
        fx.mesh.geometry.dispose();
        fx.mesh.material.dispose();
        this.skillFx.splice(i, 1);
        continue;
      }
      if (fx.kind === 'blade') {
        const e = Math.pow(p, 1.5); // accelerates toward the target
        fx.mesh.position.x = fx.startX + (fx.targetX - fx.startX) * e;
        // Crescent stays edge-on to the flight path and stretches with speed.
        fx.mesh.scale.set(0.8 + e * 0.5, 1, 1);
        setFxOpacity(fx.mesh, 1 - p * 0.4);
      } else if (fx.kind === 'megiddo') {
        const w = 1 + Math.sin(p * Math.PI) * 0.7;
        fx.mesh.scale.set(w, 1, 1);
        setFxOpacity(fx.mesh, (1 - p) * (p < 0.1 ? p * 10 : 1));
      } else if (fx.kind === 'flame') {
        fx.mesh.scale.setScalar(1 + p * 0.9);
        setFxOpacity(fx.mesh, 1 - p * p);
      } else {
        setFxOpacity(fx.mesh, 1 - p);
      }
      if (fx.mesh.material.uniforms) fx.mesh.material.uniforms.uTime.value = fx.age;
    }
    for (let i = this.battle.orbs.length - 1; i >= 0; i--) {
      const o = this.battle.orbs[i];
      o.age += dt;
      const p = Math.min(1, o.age / o.maxAge);
      if (p >= 1) {
        this.scene.remove(o.mesh);
        o.mesh.geometry.dispose();
        o.mesh.material.dispose();
        this.battle.orbs.splice(i, 1);
        continue;
      }
      const ease = p * p;
      o.mesh.position.x = o.sx + (this.strollX - o.sx) * ease;
      o.mesh.position.y = o.sy + (0.28 - o.sy) * ease + Math.sin(p * Math.PI) * 0.25;
      o.mesh.scale.setScalar(1 - p * 0.6);
    }

    // Shake while thinking hard ---------------------------------------------
    let shakeX = 0;
    let shakeY = 0;
    if (this.state === 'thinking') {
      const amp = high ? 0.06 : this.effort === 'medium' ? 0.016 : 0.004;
      const spd = high ? 46 : 24;
      shakeX = Math.sin(t * spd) * amp;
      shakeY = Math.cos(t * spd * 1.3) * amp * 0.6;

      this.ambientAccum += dt;
      const every = high ? 0.22 : this.effort === 'medium' ? 0.6 : 1.4;
      if (this.ambientAccum >= every) {
        this.ambientAccum = 0;
        this.emitParticles(high ? 'lightning' : this.effort === 'medium' ? 'sparkles' : 'bubbles', 1);
      }
    } else if (this.state === 'idle') {
      this.ambientAccum += dt;
      if (this.sleeping && this.ambientAccum >= 1.9) {
        this.ambientAccum = 0;
        this.emitParticles('zzz', 1);
      } else if (!this.sleeping && this.ambientAccum >= 4) {
        this.ambientAccum = 0;
        this.emitParticles('bubbles', 1);
      }
    }

    const lift = (this.state === 'dragging' ? 0.16 : 0) + magicLift;
    // Scaling about the origin would lift the belly off the ground; compensate.
    const groundComp = 0.5 * (this.slimeRoot.scale.y / this.sizeMul) * (1 - this.sizeMul);
    // In battle the belly rests on the forest floor; blend from the meadow height as it shrinks.
    const bw = THREE.MathUtils.clamp((1 - this.sizeMul) / (1 - BATTLE_SLIME_SCALE), 0, 1);
    const meadowY = -0.02 + groundComp;
    const floorY = (this.groundSlimeY ?? 0) + 0.5 * this.slimeRoot.scale.y - 0.01;
    const baseY = this.forest ? THREE.MathUtils.lerp(meadowY, floorY, bw) : meadowY;
    this.slimeRoot.position.set(this.strollX + shakeX, baseY + lift + this.hopY + shakeY, 0);
    this.aura.position.set(this.strollX, 0.25 + (this.hopY + magicLift) * 0.5, -0.2);
    if (this.ring) {
      // The rune circle lies on the same floor as the slime and shrinks with it.
      this.ring.position.x = this.strollX;
      const floor = this.forest ? THREE.MathUtils.lerp(-0.5, (this.groundSlimeY ?? 0) + 0.06, bw) : -0.5;
      this.ring.position.y = floor;
      const rs = THREE.MathUtils.lerp(1, this.sizeMul * 2.3, bw);
      this.ring.scale.setScalar(rs);
      this.ringUniforms.uLine.value = 1 / rs; // keep the lines a readable width when shrunk
    }

    // Dusk tone follows the battle blend; the nucleus pulses with the state's glow.
    this.uniforms.uDusk.value = this.forest ? bw : 0;
    if (this.core) {
      const pulse = 0.78 + 0.22 * Math.sin(t * 2.1) + Math.max(0, glow) * 0.9;
      this.core.position.set(0.04 * Math.sin(t * 0.7), -0.12 + 0.05 * Math.sin(t * 1.1), 0.04);
      this.coreHalo.position.copy(this.core.position);
      this.core.scale.setScalar(0.9 + 0.12 * pulse);
      this.core.material.uniforms.uOpacity.value = Math.min(1, 0.4 + pulse * 0.35);
      this.coreHalo.material.uniforms.uOpacity.value = 0.22 + pulse * 0.2;
      for (const b of this.bubbles) {
        const life = (t * b.speed + b.off) % 1;
        const fade = Math.sin(Math.PI * life);
        b.mesh.position.set(b.bx + 0.05 * Math.sin(t * 0.8 + b.off * 6), -0.3 + life * 0.85, b.bz);
        b.mesh.scale.setScalar(b.r * Math.pow(fade, 0.5) + 0.0001);
      }
    }
    if (this.shadow) {
      const lift = THREE.MathUtils.clamp(this.hopY, 0, 1);
      const fl = (this.ring ? this.ring.position.y : -0.5) - 0.003;
      const size = 2.6 * this.sizeMul * warpXZ * (1 - lift * 0.35);
      for (const m of [this.shadow, this.caustic]) {
        m.position.set(this.strollX, fl, 0);
        m.scale.set(size, size * 0.62, 1);
      }
      this.shadow.material.uniforms.uOpacity.value = 0.42 * (1 - lift * 0.7);
      this.caustic.material.uniforms.uOpacity.value = (0.16 + Math.max(0, glow) * 0.3) * (1 - lift * 0.7);
    }

    // Look + tilt: face the travel direction while hopping, or face monster in battle!
    let lookGoal = this.lookTarget;
    let lookSpeed = 9;
    if (this.sleeping) {
      lookGoal = LOOK_HOME;
      lookSpeed = 2;
    } else if (this.battle.active) {
      LOOK_TMP.set(0.85, 0.05);
      lookGoal = LOOK_TMP;
      lookSpeed = 10;
    } else if (this.hopY > 0.02 && Math.abs(this.strollTarget - this.strollX) > 0.04) {
      LOOK_TMP.set(this.crawlDir * 0.85, 0.08);
      lookGoal = LOOK_TMP;
      lookSpeed = 10;
    } else if (this.practice && this.practice.phase !== 'walk' && this.practice.phase !== 'cheer') {
      LOOK_TMP.set(0.9, 0.05); // watching the target
      lookGoal = LOOK_TMP;
      lookSpeed = 8;
    } else if (fid?.type === 'peek') {
      LOOK_TMP.set(Math.sin(fid.age * 2.2) * 0.9, 0.1 + Math.sin(fid.age * 1.3) * 0.08);
      lookGoal = LOOK_TMP;
      lookSpeed = 5;
    } else if (fid?.type === 'look' && fp < 0.75) {
      LOOK_TMP.set(fp < 0.38 ? -0.8 : 0.8, 0.12);
      lookGoal = LOOK_TMP;
      lookSpeed = 6;
    }
    this.lookCurrent.lerp(lookGoal, Math.min(1, dt * lookSpeed));
    this.dragTilt.lerp(this.dragTiltTarget, Math.min(1, dt * 10));
    this.dragTiltTarget.multiplyScalar(Math.exp(-6 * dt));

    let idleTilt = 0;
    if (this.sleeping) idleTilt = 0.05 + Math.sin(t * 0.5) * 0.03;
    const hopTravel = Math.min(1, Math.abs(velX) / 0.9);
    const hopLean =
      this.hopY > 0.004 ? -this.crawlDir * THREE.MathUtils.clamp(this.hopVel, -2.5, 2.5) * 0.05 * hopTravel : 0;
    const crawlLean = this.crawlAmt > 0.02 ? -this.crawlDir * Math.sin(this.crawlPhase) * 0.09 * this.crawlAmt : 0;

    const confusedTilt = this.state === 'confused' ? 0.14 + Math.sin(t * 3.2) * 0.04 : 0;
    this.slimeRoot.rotation.y = this.lookCurrent.x * 0.42;
    this.slimeRoot.rotation.x = -this.lookCurrent.y * 0.12 + this.dragTilt.y;
    this.slimeRoot.rotation.z = -this.dragTilt.x + confusedTilt + idleTilt + crawlLean + hopLean;

    this.blinkTimer -= dt;
    if (this.blinkTimer <= 0) {
      this.blinkAmount = 1;
      this.blinkTimer = 2.8 + Math.random() * 3.5;
    }
    if (this.blinkAmount > 0) this.blinkAmount = Math.max(0, this.blinkAmount - dt * 7);

    this._drawFace(t);

    // Particles -------------------------------------------------------------------
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const q = this.particles[i];
      q.age += dt;
      if (q.age >= q.maxAge) {
        this.scene.remove(q.sprite);
        q.sprite.material.dispose();
        this.particles.splice(i, 1);
        continue;
      }
      q.vy += q.gravity * dt;
      q.sprite.position.x += q.vx * dt;
      q.sprite.position.y += q.vy * dt;

      const life = 1 - q.age / q.maxAge;
      let alpha = Math.min(1, life * 2.2);
      if (q.sign) alpha = Math.min(1, q.age * 8, life * 2.5);
      // Fade out before reaching the edge of the canvas.
      const ex = Math.max(0, 1 - Math.max(0, Math.abs(q.sprite.position.x) - 1.1) / 0.4);
      const ey = Math.max(0, 1 - Math.max(0, q.sprite.position.y - 1.15) / 0.4);
      q.sprite.material.opacity = alpha * ex * ey;
      const pop = q.sign ? Math.min(1, q.age * 6) : 0.7 + life * 0.3;
      q.sprite.scale.set(q.baseW * pop, q.baseH * pop, 1);
    }

    this._updateCamera(dt, t);
    this.vfx.setView(this.camera, this.renderer.domElement.height);
    this.vfx.update(dt);
    this.renderer.render(this.scene, this.camera);
  }

  // Stop rendering while the window is hidden (tray/background mode).
  // -------------------------------------------------------------------------
  // Camera work: every behaviour gets its own framing, and moments of impact
  // add kicks. The rig eases toward a target each frame, so cuts never snap.
  // -------------------------------------------------------------------------
  _camKick({ z = 0, x = 0, y = 0, roll = 0, shake = 0 } = {}) {
    const k = this.camKickState;
    k.z += z;
    k.x += x;
    k.y += y;
    k.roll += roll;
    k.shake = Math.min(1.2, k.shake + shake);
  }

  _updateCamera(dt, t) {
    const k = this.camKickState;
    const T = this.camTarget;
    // Defaults: a slow, barely-there drift so even idle never feels locked off.
    let px = Math.sin(t * 0.2) * 0.12 + this.strollX * 0.35;
    let py = 1.12 + Math.sin(t * 0.27) * 0.04;
    let pz = 7.2 + Math.sin(t * 0.15) * 0.1;
    let lx = this.strollX * 0.5,
      ly = 0.1;
    let roll = 0,
      fov = 30,
      rate = 3.2,
      jitter = 0;

    const high = this.effort === 'high';
    const b = this.battle;
    if (b.active && this.monster.visible) {
      // Establishing wide: pull back far enough to hold both fighters.
      const boss = b.isBoss;
      px = 0.15 + Math.sin(t * 0.35) * 0.22;
      pz = boss ? 10.8 : 7.8;
      py = boss ? 1.9 : 1.5; // high enough to see the forest floor
      lx = 0.18;
      ly = boss ? 0.95 : 0.6;
      fov = 32;
      rate = 2.6;
      // Wind-up: tighten onto the slime just before it casts.
      const windup = THREE.MathUtils.clamp(1 - b.castTimer / 0.45, 0, 1);
      if (b.castTimer < 0.45 && !b.hits.length) {
        pz -= 1.3 * windup;
        px -= 0.5 * windup;
        lx = THREE.MathUtils.lerp(lx, this.strollX + 0.2, windup);
        ly = THREE.MathUtils.lerp(ly, 0.3, windup);
        rate = 6;
      }
      // Follow a skill in flight toward the target.
      if (this.skillFx.length) {
        lx = THREE.MathUtils.lerp(lx, (this.monsterX ?? MONSTER_X) * 0.7, 0.6);
        roll = Math.sin(t * 2.0) * 0.01 - 0.02;
        rate = 5;
      }
      if (b.recoil > 0.05) jitter = 0.5 * b.recoil;
    } else if (this.magicShowT >= 0) {
      // Magic practice: rise with the slime, hold, then pull back on the burst.
      const u = Math.min(1, this.magicShowT / 2.2);
      const rise = Math.sin(Math.min(1, u / 0.45) * Math.PI * 0.5);
      pz = 7.2 - 1.1 * rise;
      py = 1.12 - 0.5 * rise + 0.5 * u;
      ly = 0.1 + 0.45 * u;
      px = this.strollX * 0.35 + Math.sin(u * Math.PI) * 0.35;
      roll = Math.sin(u * Math.PI * 2) * 0.025;
      rate = 4.5;
    } else if (this.sleeping) {
      pz = 6.2 + Math.sin(t * 0.5) * 0.08;
      py = 0.78;
      ly = 0.0;
      rate = 1.4;
    } else if (this.state === 'thinking') {
      if (high) {
        pz = 6.0 - Math.sin(t * 0.5) * 0.12;
        py = 1.0;
        fov = 28;
        jitter = 0.12;
        rate = 2.2;
      } else {
        px = Math.sin(t * 0.45) * 0.3;
        pz = 6.7;
        py = 1.15;
        rate = 2.0;
      }
      lx = px * 0.3;
    } else if (this.state === 'excited') {
      pz = 6.3;
      py = 0.95;
      roll = Math.sin(t * 9) * 0.012;
      fov = 31;
      rate = 7;
    } else if (this.state === 'happy') {
      pz = 6.7;
      py = 1.0;
      roll = Math.sin(t * 2.2) * 0.02;
      rate = 5;
    } else if (this.state === 'error') {
      pz = 6.5;
      py = 0.6;
      ly = 0.0;
      roll = 0.07;
      jitter = 0.16;
      rate = 6;
    } else if (this.state === 'confused') {
      pz = 6.8;
      roll = Math.sin(t * 1.2) * 0.06;
      px = Math.sin(t * 0.9) * 0.1;
    } else if (this.state === 'dragging') {
      pz = 7.9;
      px = this.strollX * 0.6;
      fov = 32;
      rate = 4;
    } else if (this.eatT >= 0) {
      pz = 5.9;
      py = 0.75;
      ly = 0.0;
      rate = 4;
    } else if (this.isSpeaking) {
      pz = 6.8;
      py = 1.08;
      rate = 2.5;
    }

    T.px = px;
    T.py = py;
    T.pz = pz;
    T.lx = lx;
    T.ly = ly;
    T.roll = roll;
    T.fov = fov;
    const a = 1 - Math.exp(-rate * dt);
    const c = this.camCur;
    c.px += (T.px - c.px) * a;
    c.py += (T.py - c.py) * a;
    c.pz += (T.pz - c.pz) * a;
    c.lx += (T.lx - c.lx) * a;
    c.ly += (T.ly - c.ly) * a;
    c.roll += (T.roll - c.roll) * a;
    c.fov += (T.fov - c.fov) * a;

    // Kicks decay quickly; shake is a sum of incommensurate sines (handheld feel).
    const decay = Math.exp(-6.5 * dt);
    k.z *= decay;
    k.x *= decay;
    k.y *= decay;
    k.roll *= decay;
    k.shake *= Math.exp(-4.2 * dt);
    const sh = Math.max(k.shake, jitter);
    const shx = (Math.sin(t * 43) + Math.sin(t * 27.3 + 1.7)) * 0.5 * 0.05 * sh;
    const shy = (Math.sin(t * 37 + 0.6) + Math.sin(t * 21.1)) * 0.5 * 0.05 * sh;

    this.camera.position.set(c.px + k.x + shx, c.py + k.y + shy, c.pz + k.z);
    this.camera.lookAt(c.lx, c.ly, 0);
    this.camera.rotateZ(c.roll + k.roll + shx * 0.1);
    if (Math.abs(this.camera.fov - c.fov) > 0.01) {
      this.camera.fov = c.fov;
      this.camera.updateProjectionMatrix();
    }
  }

  pause() {
    this.paused = true;
    if (this.animFrameId) cancelAnimationFrame(this.animFrameId);
    this.animFrameId = null;
  }

  resume() {
    if (!this.paused) return;
    this.paused = false;
    this.clock.getDelta(); // discard the time spent hidden
    this._animate();
  }

  dispose() {
    if (this.animFrameId) cancelAnimationFrame(this.animFrameId);
    this.scene.traverse((o) => {
      o.geometry?.dispose?.();
      const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
      for (const m of mats) m.dispose?.();
    });
    this.vfx?.dispose();
    this.faceTexture?.dispose();
    this.renderer.dispose();
  }
}
