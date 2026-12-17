import test from 'node:test';
import assert from 'node:assert/strict';
import { ICON_SIZES } from '../../src/renderer/libs/icons';
import { PROVIDER_IDS, providerLogoSvg } from '../../src/renderer/libs/provider-icons';

test('[happy] every built-in provider returns a distinct inline SVG logo', () => {
  const seen = new Set<string>();
  for (const id of PROVIDER_IDS) {
    const svg = providerLogoSvg(id, 14);
    assert.ok(svg.startsWith('<svg class="provider-logo"'), `${id} should return an svg`);
    assert.ok(svg.includes('width="14" height="14"'), `${id} should respect size`);
    assert.ok(svg.endsWith('</svg>'));
    assert.ok(!seen.has(svg), `${id} logo should be distinct`);
    seen.add(svg);
  }
});

test('[edge] snaps off-grid icon sizes to the standard ICON_SIZES set and ignores letter case', () => {
  const svg = providerLogoSvg('  CLAUDE  ', 13);
  const m = /width="(\d+)" height="(\d+)"/.exec(svg);
  assert.ok(m);
  assert.equal(m[1], m[2]);
  assert.ok((ICON_SIZES as readonly number[]).includes(Number(m[1])));
  assert.equal(providerLogoSvg('GEMINI', 14), providerLogoSvg('gemini', 14));
});

test('[notfound] unknown provider IDs return a safe fallback SVG', () => {
  const fallback = providerLogoSvg('non-existent-cli', 14);
  assert.ok(fallback.startsWith('<svg class="provider-logo"'));
  assert.ok(fallback.endsWith('</svg>'));
  assert.equal(fallback, providerLogoSvg('another-unknown', 14));
});

test('[error] handles null, undefined and invalid sizes without throwing', () => {
  for (const badId of [null, undefined, '']) {
    const svg = providerLogoSvg(badId, Number.NaN);
    assert.ok(svg.startsWith('<svg class="provider-logo"'));
    assert.ok(svg.includes('width="16" height="16"'));
  }
});

test('[perf] generating 10,000 provider logos completes within budget', () => {
  const t0 = performance.now();
  let last = '';
  for (let i = 0; i < 10_000; i++) {
    last = providerLogoSvg(PROVIDER_IDS[i % PROVIDER_IDS.length], 14);
  }
  const elapsed = performance.now() - t0;
  assert.ok(last.length > 0);
  assert.ok(elapsed < 100, `expected < 100ms, got ${elapsed.toFixed(1)}ms`);
});
