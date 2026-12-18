import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_PREFS, PERSONALITIES, sanitizePrefs } from '../../src/shared/prefs';
import {
  ACE_EXECUTION_BLOCK,
  PERSONALITY_INSTRUCTIONS,
  buildConversationPrompt,
  personalityHint
} from '../../src/main/services/chat/prompt.service';

const WORKSPACE = { root: null, cwd: '', scope: '' };

test('[happy] sanitizePrefs accepts every supported personality preset and defaults to calm', () => {
  assert.equal(DEFAULT_PREFS.personality, 'calm');
  for (const p of PERSONALITIES) {
    const out = sanitizePrefs({ personality: p });
    assert.equal(out.personality, p);
  }
});

test('[happy] buildConversationPrompt injects the chosen personality instruction while preserving workspace rules', () => {
  const prompt = buildConversationPrompt('hello', [], 'medium', WORKSPACE, 'ask', [], [], false, 'coach');
  assert.ok(prompt.includes(PERSONALITY_INSTRUCTIONS.coach));
  assert.ok(prompt.includes('OUTPUT FORMAT (strict):'));
});

test('[edge] [error] invalid personality values fall back safely to base or calm', () => {
  const fromDefault = sanitizePrefs({ personality: 'chaotic-evil' });
  assert.equal(fromDefault.personality, 'calm');

  const fromCustomBase = sanitizePrefs({ personality: 123 }, { ...DEFAULT_PREFS, personality: 'minimal' });
  assert.equal(fromCustomBase.personality, 'minimal');

  assert.equal(personalityHint(null), PERSONALITY_INSTRUCTIONS.calm);
});

test('[perf] building prompts across all personality presets stays fast', () => {
  const t0 = performance.now();
  for (let i = 0; i < 1000; i += 1) {
    const p = PERSONALITIES[i % PERSONALITIES.length];
    buildConversationPrompt('check status', [], 'low', WORKSPACE, 'ask', [], [], false, p);
  }
  const elapsed = performance.now() - t0;
  assert.ok(elapsed < 250, `1,000 prompt builds took ${elapsed.toFixed(1)}ms`);
});

test('[happy] [edge] aceMode defaults to true, injects ACE discipline into prompts, and can be toggled off', () => {
  assert.equal(DEFAULT_PREFS.aceMode, true);
  assert.equal(sanitizePrefs({ aceMode: false }).aceMode, false);
  assert.equal(sanitizePrefs({ aceMode: 'yes' }).aceMode, true);

  const withAce = buildConversationPrompt('fix bug', [], 'medium', WORKSPACE, 'edit', [], [], false, 'calm', true);
  assert.ok(withAce.includes(ACE_EXECUTION_BLOCK));

  const withoutAce = buildConversationPrompt('fix bug', [], 'medium', WORKSPACE, 'edit', [], [], false, 'calm', false);
  assert.equal(withoutAce.includes(ACE_EXECUTION_BLOCK), false);
});
