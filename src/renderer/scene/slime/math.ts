/* Easing helpers (input is clamped to 0..1). */

export const easeOutBack = (x: number): number => {
  const c1 = 1.5;
  const c3 = c1 + 1;
  const u = Math.min(1, Math.max(0, x));
  return 1 + c3 * Math.pow(u - 1, 3) + c1 * Math.pow(u - 1, 2);
};

export const easeOutCubic = (x: number): number => 1 - Math.pow(1 - Math.min(1, Math.max(0, x)), 3);
