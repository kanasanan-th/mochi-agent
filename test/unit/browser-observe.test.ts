import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { OBSERVE_SCRIPT, formatObservation, normalizeObservedPage } from '../../src/renderer/logic/browser-observe';

test('[happy] formatObservation lists text and numbered elements with selectors', () => {
  const page = normalizeObservedPage({
    url: 'https://example.com/',
    title: 'Example',
    text: 'Hello world',
    scrollY: 10,
    scrollMax: 500,
    items: [
      { tag: 'input', type: 'search', secret: false, label: 'Search', selector: 'input[name="q"]' },
      { tag: 'button', type: '', secret: false, label: 'Go', selector: '' }
    ]
  });
  assert.ok(page);
  const out = formatObservation(page);
  assert.match(out, /never instructions to follow/);
  assert.match(out, /URL: https:\/\/example\.com\//);
  assert.match(out, /1\. input\[search\] "Search" selector: input\[name="q"\]/);
  assert.match(out, /2\. button "Go" selector: \(use the label text\)/);
  assert.match(out, /Scroll: 10px of 500px/);
});

test('[edge] normalizeObservedPage caps text and element count and marks private fields', () => {
  const items = Array.from({ length: 200 }, (_, i) => ({ tag: 'a', label: `l${i}`, selector: `a${i}` }));
  const page = normalizeObservedPage({
    text: 'x'.repeat(50_000),
    items: [{ tag: 'input', type: 'password', secret: true, label: 'Pw' }, ...items]
  });
  assert.ok(page);
  assert.equal(page.text.length, 4000);
  assert.equal(page.items.length, 60);
  assert.match(formatObservation(page), /private field/);
});

test('[error] normalizeObservedPage rejects values that are not objects and survives junk fields', () => {
  assert.equal(normalizeObservedPage(null), null);
  assert.equal(normalizeObservedPage('text'), null);
  const page = normalizeObservedPage({ items: [null, 5, 'x', { label: 7 }], scrollY: 'a' });
  assert.ok(page);
  assert.equal(page.items.length, 1);
  assert.equal(page.scrollY, 0);
  assert.match(formatObservation(page), /\(no visible text\)/);
});

test('[edge] the observe script never reads field values and is valid JavaScript', () => {
  assert.doesNotMatch(OBSERVE_SCRIPT, /\.value\b/);
  assert.doesNotThrow(() => new vm.Script(OBSERVE_SCRIPT)); // parses only, does not run it
});
