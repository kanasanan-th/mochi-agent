import test from 'node:test';
import assert from 'node:assert/strict';
import * as progression from '../../src/main/services/progression.service';
import { PALETTES, SKIN_PALETTES, applySkinColors } from '../../src/renderer/scene/slime/palettes';

test('[happy] unlockedSkins matches level thresholds and updatePrefs activates unlocked skins', () => {
  assert.deepEqual(progression.unlockedSkins(1), {
    aqua: true,
    forest: false,
    ember: false,
    sakura: false,
    void: false
  });
  assert.deepEqual(progression.unlockedSkins(6), {
    aqua: true,
    forest: true,
    ember: true,
    sakura: false,
    void: false
  });
  assert.deepEqual(progression.unlockedSkins(15), {
    aqua: true,
    forest: true,
    ember: true,
    sakura: true,
    void: true
  });

  const lv6 = { level: 6, xp: 0, totalXp: 500 };
  const switched = progression.updatePrefs(lv6, { skin: 'ember' });
  assert.equal(switched.state.prefs.skin, 'ember');
  assert.equal(switched.ui.activeSkin, 'ember');
});

test('[happy] applySkinColors preserves the exact untouched original palette for aqua and only changes colors for others', () => {
  const base = PALETTES.thinking_high;
  assert.equal(applySkinColors(base, 'aqua'), base);

  const ember = applySkinColors(base, 'ember');
  assert.equal(ember.top, SKIN_PALETTES.ember.top);
  assert.equal(ember.bottom, SKIN_PALETTES.ember.bottom);
  assert.equal(ember.deep, SKIN_PALETTES.ember.deep);
  assert.equal(ember.glow, SKIN_PALETTES.ember.glow);
  assert.equal(ember.glowAmt, base.glowAmt);
});

test('[edge] [error] locked or invalid skins are rejected and never overwrite the active skin', () => {
  const lv1 = { level: 1, xp: 0, totalXp: 0 };
  const locked = progression.updatePrefs(lv1, { skin: 'void' });
  assert.equal(locked.state.prefs.skin, 'aqua');
  assert.equal(locked.ui.activeSkin, 'aqua');

  const corrupt = progression.normalizeState({ level: 1, prefs: { skin: 'rainbow-hack' } });
  assert.equal(corrupt.prefs.skin, 'aqua');

  const savedLocked = progression.snapshotForUI({ level: 1, prefs: { skin: 'sakura' } });
  assert.equal(savedLocked.activeSkin, 'aqua');
});

test('[notfound] unknown skin name in applySkinColors falls back to the untouched base palette', () => {
  const base = PALETTES.idle;
  assert.equal(applySkinColors(base, 'nonexistent'), base);
});

test('[perf] applySkinColors stays fast for per-frame 3D animation', () => {
  const base = PALETTES.idle;
  const skins = ['aqua', 'forest', 'ember', 'sakura', 'void'];
  const t0 = performance.now();
  for (let i = 0; i < 100_000; i += 1) {
    applySkinColors(base, skins[i % skins.length]);
  }
  const elapsed = performance.now() - t0;
  assert.ok(elapsed < 150, `100,000 palette lookups took ${elapsed.toFixed(1)}ms`);
});
