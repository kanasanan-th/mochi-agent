import test from 'node:test';
import assert from 'node:assert/strict';
import { closeFrames, openFrames, originFor, springOut } from '../../src/renderer/libs/wobbly';

const scaleOf = (transform: string): [number, number] => {
  const m = /scale\(([\d.]+), ([\d.]+)\)/.exec(transform);
  assert.ok(m, `no scale in ${transform}`);
  return [Number(m[1]), Number(m[2])];
};
const skewOf = (transform: string): number => Number(/skewX\((-?[\d.]+)deg\)/.exec(transform)?.[1] ?? NaN);

test('[happy] the spring starts at 0, overshoots 1 and settles on 1', () => {
  assert.equal(springOut(0), 0);
  assert.ok(Math.abs(springOut(1) - 1) < 0.05);
  const peak = Math.max(...Array.from({ length: 101 }, (_, i) => springOut(i / 100)));
  assert.ok(peak > 1.05, `expected an overshoot, got ${peak}`);
});

test('[happy] opening grows from a point to full size, wobbling, and ends upright and visible', () => {
  const f = openFrames();
  const [sx0, sy0] = scaleOf(f[0].transform);
  const [sx1, sy1] = scaleOf(f[f.length - 1].transform);
  assert.ok(sx0 < 0.05 && sy0 < 0.05);
  assert.ok(Math.abs(sx1 - 1) < 0.05 && Math.abs(sy1 - 1) < 0.05);
  assert.equal(f[0].opacity, 0);
  assert.equal(f[f.length - 1].opacity, 1);
  const skews = f.map((x) => skewOf(x.transform));
  assert.ok(Math.max(...skews) > 1 && Math.min(...skews) < -1, 'the skew swings both ways');
  assert.ok(Math.abs(skews[skews.length - 1]) < 0.5, 'and calms down by the end');
  assert.ok(
    f.some((x) => scaleOf(x.transform)[0] > 1.02),
    'the width overshoots'
  );
});

test('[happy] closing swells slightly, then shrinks into the slime and fades out', () => {
  const f = closeFrames();
  assert.ok(
    f.some((x) => scaleOf(x.transform)[0] > 1.02),
    'a little anticipation first'
  );
  const [sx, sy] = scaleOf(f[f.length - 1].transform);
  assert.ok(sx <= 0.03 && sy <= 0.03);
  assert.ok(f[f.length - 1].opacity <= 0.01);
  const widths = f.slice(4).map((x) => scaleOf(x.transform)[0]);
  assert.deepEqual(
    widths,
    [...widths].sort((a, b) => b - a),
    'after the swell it only shrinks'
  );
});

test('[edge] frames are ordered, start at 0 and end at 1, and the scale never reaches 0 or goes negative', () => {
  for (const f of [openFrames({ steps: 5 }), closeFrames({ steps: 5 }), openFrames({ steps: 120 })]) {
    assert.equal(f[0].offset, 0);
    assert.equal(f[f.length - 1].offset, 1);
    for (let i = 1; i < f.length; i++) assert.ok(f[i].offset > f[i - 1].offset);
    for (const x of f) {
      const [a, b] = scaleOf(x.transform);
      assert.ok(a >= 0.02 && b >= 0.02, x.transform);
      assert.ok(x.opacity >= 0 && x.opacity <= 1);
    }
  }
});

test('[edge] the origin is the slime centre in panel coordinates, at the panel edge nearest the slime', () => {
  const panel = { left: 10, top: 20, width: 400, height: 300 } as DOMRect;
  const below = { left: 150, top: 340, width: 100, height: 100 } as DOMRect;
  assert.equal(originFor(panel, below), '190px 300px');
  const above = { left: 150, top: -90, width: 100, height: 100 } as DOMRect;
  assert.equal(originFor(panel, above), '190px 0px');
});

test('[perf] building the keyframes is instant', () => {
  const t0 = performance.now();
  for (let i = 0; i < 2000; i++) {
    openFrames();
    closeFrames();
  }
  assert.ok(performance.now() - t0 < 1000);
});

/* ---- wobble while dragging ---- */
import { DRAG_WOBBLE, dragTransform, isSettled, newDragSpring, stepDragSpring } from '../../src/renderer/libs/wobbly';

const run = (vx: number, vy: number, seconds: number, dt = 1 / 60) => {
  const s = newDragSpring();
  const trace: number[] = [];
  for (let t = 0; t < seconds; t += dt) {
    stepDragSpring(s, vx, vy, dt);
    trace.push(s.sway);
  }
  return { s, trace };
};

test('[happy] the chat lags opposite to the drag direction and builds up with speed', () => {
  const right = run(1200, 0, 0.5).s;
  const left = run(-1200, 0, 0.5).s;
  assert.ok(right.sway < -0.2, `dragging right sways left, got ${right.sway}`);
  assert.ok(left.sway > 0.2);
  assert.ok(Math.abs(run(400, 0, 0.5).s.sway) < Math.abs(right.sway), 'a slower drag sways less');
  assert.ok(run(0, 1200, 0.5).s.stretch < -0.2, 'dragging down stretches the other way');
});

test('[happy] after the drag stops it jiggles (overshoots) and then settles by itself', () => {
  const s = newDragSpring();
  for (let i = 0; i < 40; i++) stepDragSpring(s, 1400, 0, 1 / 60);
  const signs: number[] = [];
  let settledAt = -1;
  for (let i = 0; i < 240; i++) {
    stepDragSpring(s, 0, 0, 1 / 60);
    signs.push(Math.sign(s.sway));
    if (settledAt < 0 && isSettled(s)) settledAt = i;
  }
  assert.ok(
    signs.some((v, i) => i > 0 && v !== 0 && signs[i - 1] !== 0 && v !== signs[i - 1]),
    'it swings past the middle at least once'
  );
  assert.ok(settledAt >= 0 && settledAt < 180, `settles within 3 s (took ${settledAt} frames)`);
});

test('[edge] the motion never leaves the safe range, even for a violent flick, a tiny step or a huge pause', () => {
  const s = newDragSpring();
  for (let i = 0; i < 300; i++) stepDragSpring(s, i % 2 ? 90000 : -90000, i % 3 ? 90000 : -90000, 1 / 60);
  assert.ok(Math.abs(s.sway) <= DRAG_WOBBLE.limit && Math.abs(s.stretch) <= DRAG_WOBBLE.limit);
  const t = newDragSpring();
  stepDragSpring(t, 1000, 0, 0);
  assert.deepEqual([t.sway, t.swayV], [0, 0], 'no time passed, nothing moved');
  stepDragSpring(t, 1000, 0, 5); /* a long stall is treated as one short step */
  assert.ok(Number.isFinite(t.sway) && Math.abs(t.sway) < 0.2);
  /* the picture itself stays inside the room the window leaves around the chat */
  const extreme = dragTransform({ sway: DRAG_WOBBLE.limit, swayV: 0, stretch: DRAG_WOBBLE.limit, stretchV: 0 });
  assert.match(extreme, /translateX\(15\.00px\)/);
  assert.match(extreme, /rotate\(4\.000deg\)/);
  assert.match(extreme, /skewX\(-5\.250deg\)/);
  assert.match(extreme, /scale\(0\.9719, 1\.0562\)/);
  /* dragging right (negative sway) shifts and tilts the chat left */
  const swayLeft = dragTransform({ sway: -1, swayV: 0, stretch: 0, stretchV: 0 });
  assert.match(swayLeft, /translateX\(-12\.00px\) rotate\(-3\.200deg\).*skewX\(4\.200deg\)/);
});

test('[edge] a spring at rest is settled and draws no transform change', () => {
  assert.equal(isSettled(newDragSpring()), true);
  assert.equal(
    dragTransform(newDragSpring()),
    'translateX(0.00px) rotate(0.000deg) scale(1.0000, 1.0000) skewX(0.000deg)'
  );
  assert.equal(isSettled({ sway: 0.3, swayV: 0, stretch: 0, stretchV: 0 }), false);
});

test('[error] bad numbers (NaN, Infinity) are ignored and cannot poison the springs', () => {
  const s = newDragSpring();
  stepDragSpring(s, 800, 0, 1 / 60);
  stepDragSpring(s, Number.NaN, Number.POSITIVE_INFINITY, Number.NaN);
  assert.ok([s.sway, s.swayV, s.stretch, s.stretchV].every(Number.isFinite));
  const bad = { sway: Number.NaN, swayV: 1, stretch: 0, stretchV: 0 };
  stepDragSpring(bad, 500, 0, 1 / 60);
  assert.ok(
    [bad.sway, bad.swayV, bad.stretch, bad.stretchV].every(Number.isFinite),
    'a spring that already went bad recovers'
  );
});

test('[perf] ten thousand physics steps take no time', () => {
  const s = newDragSpring();
  const t0 = performance.now();
  for (let i = 0; i < 10_000; i++) stepDragSpring(s, 500, 300, 1 / 60);
  assert.ok(performance.now() - t0 < 200);
});
