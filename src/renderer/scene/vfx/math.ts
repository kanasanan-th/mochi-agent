import * as THREE from 'three';
import type { Rgb } from './types';

export const rand = (a: number, b: number): number => a + Math.random() * (b - a);
export const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));
export const smooth = (a: number, b: number, x: number): number => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

export const hex = (c: number): Rgb => {
  const k = new THREE.Color(c);
  return [k.r, k.g, k.b];
};
