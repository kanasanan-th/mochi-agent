import * as THREE from 'three';
import type { PaletteDef } from '../../types/scene.types';

/* Colours are authored in plain sRGB and written straight to the canvas. */
export const PALETTES: Record<string, PaletteDef> = {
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

export const toColor = (hex: string): THREE.Color => new THREE.Color(hex);

/* Nudge the cool body colours toward aqua so the gel sits with the green forest
   and the teal rune ring; warm glows (gold highlights) are left alone. */
{
  const hsl = { h: 0, s: 0, l: 0 };
  const shift = (hex: string, dh: number, ds: number): string => {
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

/* Color-only elemental skin overrides. "aqua" returns the untouched original PALETTES so the classic slime never changes. */
export const SKIN_PALETTES: Record<string, Omit<PaletteDef, 'glowAmt'>> = {
  forest: { top: '#b2f0c8', bottom: '#5fc68a', deep: '#2f8f5b', glow: '#b8ffcf' },
  ember: { top: '#ffd8a8', bottom: '#f0955a', deep: '#c85a32', glow: '#ffe29c' },
  sakura: { top: '#ffd8eb', bottom: '#f29bc4', deep: '#c85d92', glow: '#ffe6f2' },
  void: { top: '#d2c4ff', bottom: '#9b82f2', deep: '#5c42b8', glow: '#dfd4ff' }
};

export function applySkinColors(base: PaletteDef, skin: string): PaletteDef {
  if (!skin || skin === 'aqua') return base;
  const override = SKIN_PALETTES[skin];
  if (!override) return base;
  return { ...override, glowAmt: base.glowAmt };
}
