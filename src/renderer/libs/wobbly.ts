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

/* The system asks for less motion, or the user turned "Reduce motion" on in Settings. */
export const reducedMotion = (): boolean =>
  (typeof document !== 'undefined' && document.documentElement.classList.contains('reduce-motion')) ||
  (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches);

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

/* ---------------------------------------------------------------------------
   Wobble while the pet is dragged with the chat open. The whole window moves, so the chat would travel stiffly;
   instead two springs lag behind the drag speed: one sways the chat sideways (a small skew about the slime) and
   one stretches it up and down. They settle with a few jiggles when the drag stops.
   The room around the chat inside the window is small, so the motion is kept subtle on purpose.
   ------------------------------------------------------------------------ */

export interface DragSpring {
  /* position and velocity of the sideways sway and of the vertical stretch, each in -1..1 units */
  sway: number;
  swayV: number;
  stretch: number;
  stretchV: number;
}

export const DRAG_WOBBLE = {
  /* Drag speed (px/s) that moves a spring all the way. */
  fullSpeed: 900,
  /* Spring constants: higher stiffness = quicker, lower damping = more jiggle. */
  stiffness: 170,
  damping: 8.5,
  /* How far a full spring moves the chat: horizontal lag (px), tilt (deg), shear (deg), and stretch. */
  maxShiftPx: 12,
  maxRotateDeg: 3.2,
  maxSkewDeg: 4.2,
  maxStretch: 0.045,
  /* Overshoot cap so a violent flick cannot throw the chat out of the window. */
  limit: 1.25
} as const;

export const newDragSpring = (): DragSpring => ({ sway: 0, swayV: 0, stretch: 0, stretchV: 0 });

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/* One physics step. (vx, vy) is the drag velocity in px/s; the chat lags opposite to it. Mutates `s`. */
export function stepDragSpring(s: DragSpring, vxIn: number, vyIn: number, dtSeconds: number): DragSpring {
  /* A bad number (NaN, Infinity) from an odd pointer event is ignored, and a spring that already went bad is reset. */
  const vx = Number.isFinite(vxIn) ? vxIn : 0;
  const vy = Number.isFinite(vyIn) ? vyIn : 0;
  if (![s.sway, s.swayV, s.stretch, s.stretchV].every(Number.isFinite)) Object.assign(s, newDragSpring());
  const dt = clamp(Number.isFinite(dtSeconds) ? dtSeconds : 0, 0, 1 / 30);
  const { fullSpeed, stiffness, damping, limit } = DRAG_WOBBLE;
  const targetSway = clamp(-vx / fullSpeed, -1, 1);
  const targetStretch = clamp(-vy / fullSpeed, -1, 1);
  s.swayV += (-stiffness * (s.sway - targetSway) - damping * s.swayV) * dt;
  s.sway = clamp(s.sway + s.swayV * dt, -limit, limit);
  s.stretchV += (-stiffness * (s.stretch - targetStretch) - damping * s.stretchV) * dt;
  s.stretch = clamp(s.stretch + s.stretchV * dt, -limit, limit);
  return s;
}

export const isSettled = (s: DragSpring): boolean =>
  Math.abs(s.sway) < 0.004 && Math.abs(s.swayV) < 0.02 && Math.abs(s.stretch) < 0.004 && Math.abs(s.stretchV) < 0.02;

export function dragTransform(s: DragSpring): string {
  const txVal = s.sway * DRAG_WOBBLE.maxShiftPx;
  const rotVal = s.sway * DRAG_WOBBLE.maxRotateDeg;
  /* With transform-origin at the bottom (the slime), positive skewX leans the top edge left. */
  const skewVal = -s.sway * DRAG_WOBBLE.maxSkewDeg;
  const tx = (Math.abs(txVal) < 1e-6 ? 0 : txVal).toFixed(2);
  const rot = (Math.abs(rotVal) < 1e-6 ? 0 : rotVal).toFixed(3);
  const skew = (Math.abs(skewVal) < 1e-6 ? 0 : skewVal).toFixed(3);
  const sy = (1 + s.stretch * DRAG_WOBBLE.maxStretch).toFixed(4);
  const sx = (1 - s.stretch * DRAG_WOBBLE.maxStretch * 0.5).toFixed(4);
  return `translateX(${tx}px) rotate(${rot}deg) scale(${sx}, ${sy}) skewX(${skew}deg)`;
}

export interface DragWobble {
  /* The window moved by (dx, dy) screen pixels since the last call. */
  feed(dx: number, dy: number, now?: number): void;
  /* The drag ended: let the springs settle. */
  release(): void;
  /* Drop any wobble at once (chat closed, page left). */
  stop(): void;
}

/* Applies the drag springs to `panel` on every animation frame while there is motion, then clears itself. It never
   fights the open/close animation: while one runs it only keeps the physics going. */
export function createDragWobble(panel: HTMLElement, slime: HTMLElement): DragWobble {
  const spring = newDragSpring();
  let vx = 0;
  let vy = 0;
  let lastFeed = 0;
  let held = false;
  let raf = 0;
  let lastFrame = 0;

  const clear = (): void => {
    panel.style.transform = '';
    panel.style.transformOrigin = '';
    Object.assign(spring, newDragSpring());
    vx = vy = 0;
  };

  const frame = (t: number): void => {
    raf = 0;
    const dt = lastFrame ? (t - lastFrame) / 1000 : 1 / 60;
    lastFrame = t;
    /* No new movement for a moment means the drag is paused or over: the target speed falls back to zero. */
    if (!held || t - lastFeed > 70) {
      vx *= 0.6;
      vy *= 0.6;
    }
    stepDragSpring(spring, vx, vy, dt);
    const busy = panel.getAnimations().length > 0 || panel.classList.contains('hidden');
    if (!held && isSettled(spring) && Math.abs(vx) < 1 && Math.abs(vy) < 1) {
      clear();
      lastFrame = 0;
      return;
    }
    if (!busy) {
      /* the origin is measured once, before the first transform, so the transformed box does not feed back into it */
      if (!panel.style.transformOrigin) {
        panel.style.transformOrigin = originFor(panel.getBoundingClientRect(), slime.getBoundingClientRect());
      }
      panel.style.transform = dragTransform(spring);
    }
    raf = requestAnimationFrame(frame);
  };

  const wake = (): void => {
    if (!raf) raf = requestAnimationFrame(frame);
  };

  return {
    feed(dx, dy, now = performance.now()) {
      if (reducedMotion() || panel.classList.contains('hidden')) return;
      const dt = lastFeed ? Math.max(8, now - lastFeed) / 1000 : 1 / 60;
      /* smooth the speed a little so single noisy events do not make it twitch */
      vx = vx * 0.5 + (dx / dt) * 0.5;
      vy = vy * 0.5 + (dy / dt) * 0.5;
      lastFeed = now;
      held = true;
      wake();
    },
    release() {
      held = false;
      lastFeed = 0;
      wake();
    },
    stop() {
      held = false;
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      lastFrame = 0;
      clear();
    }
  };
}
