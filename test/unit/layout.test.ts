import test from 'node:test';
import assert from 'node:assert/strict';
import type { LayoutInput } from '../../src/main/types/layout.types';
import { resolveLayout, slimeTopFor } from '../../src/main/services/layout.service';

const base = { height: 740, preferred: 740, minHeight: 500, width: 460, zone: 200 };
const area = { x: 0, y: 0, width: 1920, height: 1040 };

// What the main process does after a layout decision: the window now has the
// returned size and orientation.
const settle = (input: LayoutInput) => {
  const r = resolveLayout(input);
  return { r, again: resolveLayout({ ...input, x: r.x, y: r.y, flipped: r.flipped, height: r.height }) };
};

test('[happy] a slime low on the screen keeps the normal layout at full height', () => {
  const r = resolveLayout({ ...base, x: 1400, y: 300, flipped: false, area });
  assert.deepEqual(r, { x: 1400, y: 300, width: 460, height: 740, flipped: false });
});

test('[happy] too close to the top: the layout flips and the slime stays where it was', () => {
  const y = -200;
  const before = slimeTopFor(y, false, base.height, base.zone);
  const r = resolveLayout({ ...base, x: 1400, y, flipped: false, area });
  assert.equal(r.flipped, true);
  assert.equal(slimeTopFor(r.y, r.flipped, r.height, base.zone), before);
});

test('[edge] the slime never leaves the screen, whatever the input', () => {
  for (let y = -900; y <= 1500; y += 37) {
    for (const flipped of [false, true]) {
      const r = resolveLayout({ ...base, x: 700, y, flipped, area });
      const top = slimeTopFor(r.y, r.flipped, r.height, base.zone);
      assert.ok(top >= area.y, `slime above the screen for y=${y}, flipped=${flipped}`);
      assert.ok(top + base.zone <= area.y + area.height, `slime below the screen for y=${y}, flipped=${flipped}`);
    }
  }
});

test('[edge] the whole window stays on screen at every slime position', () => {
  for (let y = -900; y <= 1500; y += 17) {
    const r = resolveLayout({ ...base, x: 700, y, flipped: false, area });
    assert.ok(r.y >= area.y, `window above the screen for y=${y} (got ${r.y})`);
    assert.ok(r.y + r.height <= area.y + area.height, `window below the screen for y=${y} (got ${r.y}+${r.height})`);
  }
});

test('[happy] a slime in the middle of the screen gets a shorter window instead of a cut-off chat', () => {
  // Slime centred vertically on a 1040px screen: neither side holds a full 740px window.
  const y = 520 - 100 + 2 - (740 - 200 - 2); // normal layout with the slime centred
  const r = resolveLayout({ ...base, x: 700, y, flipped: false, area });
  assert.ok(r.height < 740, `expected a shorter window, got ${r.height}`);
  assert.ok(r.height >= base.minHeight);
  assert.ok(r.y >= area.y && r.y + r.height <= area.y + area.height);
});

test('[edge] the window is never shorter than the minimum, even on a short screen', () => {
  const short = { x: 0, y: 0, width: 1366, height: 560 };
  for (let y = -500; y <= 700; y += 41) {
    const r = resolveLayout({ ...base, height: 540, preferred: 540, x: 100, y, flipped: false, area: short });
    assert.ok(r.height >= base.minHeight, `height ${r.height} below the minimum for y=${y}`);
  }
});

test('[edge] the layout is stable: resolving its own result changes nothing', () => {
  for (let y = -900; y <= 1500; y += 29) {
    for (const flipped of [false, true]) {
      const { r, again } = settle({ ...base, x: 300, y, flipped, area });
      assert.deepEqual(again, r, `not stable for y=${y}, flipped=${flipped}`);
    }
  }
});

test('[edge] growing back: a window shortened earlier returns to full height when there is room', () => {
  // Slime top at 450: neither 450px above nor 390px below fit a full chat.
  const squeezed = resolveLayout({ ...base, x: 700, y: 450 + 200 + 2 - 740, flipped: false, area });
  assert.ok(squeezed.height < 740);
  // The user drags the slime down to the bottom of the screen.
  const slimeTop = 800;
  const y = slimeTop + 200 + 2 - squeezed.height; // normal layout, current (short) height
  const r = resolveLayout({ ...base, height: squeezed.height, x: 700, y, flipped: squeezed.flipped, area });
  assert.equal(r.height, 740);
});

test('[edge] x is clamped to the work area on both sides', () => {
  assert.equal(resolveLayout({ ...base, x: -500, y: 300, flipped: false, area }).x, 0);
  assert.equal(resolveLayout({ ...base, x: 5000, y: 300, flipped: false, area }).x, 1920 - 460);
});

test('[edge] works on a second display that does not start at 0,0', () => {
  const second = { x: -1920, y: 200, width: 1920, height: 1000 };
  const r = resolveLayout({ ...base, x: -1500, y: 500, flipped: false, area: second });
  assert.ok(r.x >= second.x && r.x + base.width <= second.x + second.width);
  const top = slimeTopFor(r.y, r.flipped, r.height, base.zone);
  assert.ok(top >= second.y && top + base.zone <= second.y + second.height);
  assert.ok(r.y >= second.y && r.y + r.height <= second.y + second.height);
});

test('[happy] lockFlip keeps the current side even where the layout would normally flip', () => {
  const y = -200; // would flip
  assert.equal(resolveLayout({ ...base, x: 700, y, flipped: false, area }).flipped, true);
  const locked = resolveLayout({ ...base, x: 700, y, flipped: false, area, lockFlip: true });
  assert.equal(locked.flipped, false);
  const lockedFlipped = resolveLayout({ ...base, x: 700, y: 300, flipped: true, area, lockFlip: true });
  assert.equal(lockedFlipped.flipped, true);
});

test('[happy] resizing the chat: the slime stays where it is while the window grows and shrinks', () => {
  const y = 300;
  const start = resolveLayout({ ...base, x: 700, y, flipped: false, area });
  const slime = slimeTopFor(start.y, start.flipped, start.height, base.zone);
  for (const preferred of [500, 620, 740, 900, 1000]) {
    const r = resolveLayout({
      ...base,
      preferred,
      height: start.height,
      x: 700,
      y: start.y,
      flipped: false,
      area,
      lockFlip: true
    });
    assert.equal(slimeTopFor(r.y, r.flipped, r.height, base.zone), slime, `slime moved for preferred=${preferred}`);
    assert.ok(r.y >= area.y && r.y + r.height <= area.y + area.height);
  }
});

test('[edge] resizing the chat: it grows only as far as the screen allows', () => {
  const r = resolveLayout({ ...base, preferred: 5000, x: 700, y: 300, flipped: false, area, lockFlip: true });
  assert.ok(r.height <= 300 + 200 + 2 + 0 + 740 + 1000, 'sanity');
  assert.ok(r.y >= area.y, 'window never goes above the screen');
  const tall = resolveLayout({ ...base, preferred: 5000, x: 700, y: 300, flipped: false, area });
  assert.ok(tall.y + tall.height <= area.y + area.height);
});

test('[happy] resizing in the flipped layout grows downwards, and the slime still does not move', () => {
  const start = resolveLayout({ ...base, x: 700, y: -250, flipped: false, area }); // flips: slime near the top
  assert.equal(start.flipped, true);
  const slime = slimeTopFor(start.y, true, start.height, base.zone);
  const r = resolveLayout({
    ...base,
    preferred: 600,
    height: start.height,
    x: 700,
    y: start.y,
    flipped: true,
    area,
    lockFlip: true
  });
  assert.equal(slimeTopFor(r.y, true, r.height, base.zone), slime);
  assert.equal(r.y, start.y, 'the top edge stays put when growing downwards');
});

test('[edge] width: unchanged when nothing asks for a different one', () => {
  const r = resolveLayout({ ...base, x: 700, y: 300, flipped: false, area });
  assert.equal(r.width, 460);
  assert.equal(r.x, 700);
});

test('[happy] width: growing keeps the window centred on the slime', () => {
  const r = resolveLayout({
    ...base,
    x: 700,
    y: 300,
    flipped: false,
    area,
    preferredWidth: 760,
    minWidth: 460,
    maxWidth: 1100
  });
  assert.equal(r.width, 760);
  assert.equal(r.x + r.width / 2, 700 + 460 / 2, 'the centre did not move');
});

test('[edge] width: limited by the maximum, the minimum and the screen', () => {
  const grow = (w: number, extra: Partial<LayoutInput> = {}) =>
    resolveLayout({
      ...base,
      x: 700,
      y: 300,
      flipped: false,
      area,
      preferredWidth: w,
      minWidth: 460,
      maxWidth: 1100,
      ...extra
    });
  assert.equal(grow(5000).width, 1100);
  assert.equal(grow(100).width, 460);
  assert.equal(grow(5000, { area: { x: 0, y: 0, width: 900, height: 1040 } }).width, 900);
});

test('[edge] width: near a screen edge the window slides to stay on screen', () => {
  const r = resolveLayout({
    ...base,
    x: 1800,
    y: 300,
    flipped: false,
    area,
    preferredWidth: 900,
    minWidth: 460,
    maxWidth: 1100
  });
  assert.equal(r.x + r.width, 1920);
  const left = resolveLayout({
    ...base,
    x: -50,
    y: 300,
    flipped: false,
    area,
    preferredWidth: 900,
    minWidth: 460,
    maxWidth: 1100
  });
  assert.equal(left.x, 0);
});

test('[edge] width and height together are stable when resolved again', () => {
  const input = {
    ...base,
    x: 400,
    y: 100,
    flipped: false,
    area,
    preferredWidth: 800,
    minWidth: 460,
    maxWidth: 1100,
    preferred: 900
  };
  const r = resolveLayout(input);
  const again = resolveLayout({ ...input, x: r.x, y: r.y, width: r.width, height: r.height, flipped: r.flipped });
  assert.deepEqual(again, r);
});

test('[perf] resolving the layout 20,000 times is instant', () => {
  const t0 = performance.now();
  for (let i = 0; i < 20_000; i++) resolveLayout({ ...base, x: i % 1700, y: (i * 7) % 900, flipped: false, area });
  assert.ok(performance.now() - t0 < 1000);
});
