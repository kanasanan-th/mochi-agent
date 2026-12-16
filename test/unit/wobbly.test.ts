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
