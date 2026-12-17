import test from 'node:test';
import assert from 'node:assert/strict';
import { ICON_SIZES, snapIconSize, strokeFor } from '../../src/renderer/libs/icons';

test('[happy] any requested size lands on 12, 14 or 16 (a tie goes up)', () => {
  assert.deepEqual([10, 11, 12, 13, 14, 15, 16, 18, 24].map(snapIconSize), [12, 12, 12, 14, 14, 16, 16, 16, 16]);
  assert.deepEqual([...ICON_SIZES], [12, 14, 16]);
});

test('[error] nonsense sizes fall back to the large size', () => {
  assert.deepEqual([0, -3, Number.NaN, Number.POSITIVE_INFINITY].map(snapIconSize), [16, 16, 16, 16]);
});

test('[edge] the line is widened as the icon shrinks, so its width on screen stays about the same', () => {
  for (const size of ICON_SIZES) {
    const onScreen = (strokeFor(size) * size) / 16;
    assert.ok(Math.abs(onScreen - 1.4) < 0.02, `${size}px draws ${onScreen}px`);
  }
});
