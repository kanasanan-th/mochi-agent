/* "Wobbly windows" for the chat panel: it springs out of the slime when it opens, jiggles as it settles, and is
   sucked back into the slime when it closes. Pure keyframe maths so the shape of the motion can be unit-tested;
   the DOM part (animateWobbly) only plays the keyframes with the Web Animations API. */

export type WobblyFrame = {
  offset: number;
  transform: string;
  opacity: number;
};

export interface WobblyOptions {
  /* Number of keyframes sampled from the spring; more is smoother. */
  steps?: number;
  /* Skew in degrees at the start of the wobble. */
  skew?: number;
}

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));

/* A damped spring that goes from 0 to 1 and overshoots: 1 - e^(-ζωt) * (cos(ω_d t) + ζ/√(1-ζ²) sin(ω_d t)). */
export function springOut(t: number, damping = 0.42, freq = 9): number {
  const u = clamp01(t);
  const wd = freq * Math.sqrt(1 - damping * damping);
  const decay = Math.exp(-damping * freq * u);
  return 1 - decay * (Math.cos(wd * u) + ((damping * freq) / wd) * Math.sin(wd * u));
}

/* Keyframes for opening: grows from a point (the slime) to full size with an elastic overshoot, with a skew that
   swings the other way on each rebound, like a jelly. */
export function openFrames({ steps = 36, skew = 7 }: WobblyOptions = {}): WobblyFrame[] {
  const frames: WobblyFrame[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const sx = Math.max(0.02, springOut(t, 0.46, 8.5));
    /* The height follows a slightly later spring, so width and height do not wobble in step. */
    const sy = Math.max(0.02, springOut(clamp01(t * 0.92), 0.4, 9.5));
    const decay = Math.exp(-4.2 * t);
    const sk = skew * decay * Math.sin(t * Math.PI * 5.2);
    frames.push({
      offset: t,
      transform: `scale(${sx.toFixed(4)}, ${sy.toFixed(4)}) skewX(${sk.toFixed(3)}deg)`,
      opacity: clamp01(t * 6)
    });
  }
  return frames;
}

/* Keyframes for closing: a short anticipation (the panel swells a little), then it is pulled into the slime. */
export function closeFrames({ steps = 18, skew = 9 }: WobblyOptions = {}): WobblyFrame[] {
  const frames: WobblyFrame[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const swell = t < 0.2 ? 1 + 0.05 * Math.sin((t / 0.2) * Math.PI) : 1;
    const u = t < 0.2 ? 0 : (t - 0.2) / 0.8;
    const eased = Math.pow(clamp01(u), 2.1);
    const s = Math.max(0.02, swell - eased * 0.98);
    const sk = skew * Math.sin(t * Math.PI * 2.4) * (1 - t);
    frames.push({
      offset: t,
      transform: `scale(${s.toFixed(4)}, ${Math.max(0.02, s * (1 - 0.12 * eased)).toFixed(4)}) skewX(${sk.toFixed(3)}deg)`,
      opacity: clamp01(1 - Math.pow(t, 3))
    });
  }
  return frames;
}

/* Where the panel grows from: the slime's centre, in the panel's own coordinates. */
export function originFor(panel: DOMRect, slime: DOMRect): string {
  const x = slime.left + slime.width / 2 - panel.left;
  const above = slime.top + slime.height / 2 >= panel.top + panel.height / 2;
  const y = above ? panel.height : 0;
  return `${Math.round(x)}px ${Math.round(y)}px`;
}

export const reducedMotion = (): boolean =>
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

let running: Animation | null = null;

/* Plays the opening or closing wobble on `panel`; the promise resolves when it ends (or is cancelled). */
export function animateWobbly(panel: HTMLElement, slime: HTMLElement, mode: 'open' | 'close'): Promise<void> {
  running?.cancel();
  running = null;
  if (reducedMotion() || typeof panel.animate !== 'function') return Promise.resolve();
  const origin = originFor(panel.getBoundingClientRect(), slime.getBoundingClientRect());
  panel.style.transformOrigin = origin;
  const frames = mode === 'open' ? openFrames() : closeFrames();
  const anim = panel.animate(frames, {
    duration: mode === 'open' ? 720 : 340,
    easing: 'linear',
    fill: mode === 'close' ? 'forwards' : 'none'
  });
  running = anim;
  return anim.finished.then(
    () => {
      if (running === anim) running = null;
    },
    () => undefined
  );
}

/* Drops the close animation's held end state (the panel is hidden by then) and the origin override. */
export function clearWobbly(panel: HTMLElement): void {
  /* A finished close animation keeps its end state (fill: forwards) until it is cancelled, so cancel by element. */
  for (const a of panel.getAnimations()) a.cancel();
  running = null;
  panel.style.transformOrigin = '';
}
