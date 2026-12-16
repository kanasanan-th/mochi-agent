import test from 'node:test';
import assert from 'node:assert/strict';
import { formatModelName, formatModelLabel, reconcileSelection } from '../../src/renderer/logic/model-format';

test('[edge] formatModelName: defaults and empty values', () => {
  assert.equal(formatModelName('default'), 'Default');
  assert.equal(formatModelName('DEFAULT'), 'Default');
  assert.equal(formatModelName(''), 'Default');
  assert.equal(formatModelName(null), 'Default');
  assert.equal(formatModelName(undefined), 'Default');
});

test('[edge] formatModelName: hyphenated versions become dots and Title Case', () => {
  assert.equal(formatModelName('claude-sonnet-4-6'), 'Claude Sonnet 4.6');
  assert.equal(formatModelName('claude-opus-4-6'), 'Claude Opus 4.6');
  assert.equal(formatModelName('claude-sonnet-5-5'), 'Claude Sonnet 5.5');
  assert.equal(formatModelName('gemini-2-0-1-pro'), 'Gemini 2.0.1 Pro');
  assert.equal(formatModelName('gemini-4-hydrogen'), 'Gemini 4 Hydrogen');
  assert.equal(formatModelName('gemini-2.5-flash-lite'), 'Gemini 2.5 Flash Lite');
});

test('[edge] formatModelName: preserves acronyms, 1-letter prefixes, and 4o', () => {
  assert.equal(formatModelName('gpt-5.3-codex'), 'GPT 5.3 Codex');
  assert.equal(formatModelName('gpt-4o-mini'), 'GPT 4o Mini');
  assert.equal(formatModelName('o3-mini'), 'O3 Mini');
  assert.equal(formatModelName('o1'), 'O1');
  assert.equal(formatModelName('deepseek-r1:8b'), 'DeepSeek R1 8B');
});

test('[edge] formatModelName: handles Ollama tags and glued word+version names', () => {
  assert.equal(formatModelName('qwen2.5-coder:14b'), 'Qwen 2.5 Coder 14B');
  assert.equal(formatModelName('llama3.3:latest'), 'Llama 3.3');
  assert.equal(formatModelName('qwen2.5:7b-q4_K_M'), 'Qwen 2.5 7B Q4 K M');
});

test('[edge] formatModelName: does not merge date stamps into version numbers', () => {
  assert.equal(formatModelName('claude-3-5-sonnet-20241022'), 'Claude 3.5 Sonnet 20241022');
  assert.equal(formatModelName('gpt-4o-2024-08-06'), 'GPT 4o 2024 08 06');
});

test('[edge] formatModelName: handles OpenCode vendor/model slashes', () => {
  assert.equal(formatModelName('anthropic/claude-sonnet-4-5'), 'Anthropic / Claude Sonnet 4.5');
  assert.equal(formatModelName('openai/gpt-5.3-codex'), 'OpenAI / GPT 5.3 Codex');
});

test('[happy] formatModelLabel: keeps clean human labels and formats raw slug labels', () => {
  const provider = {
    id: 'test',
    models: [
      { id: 'default', label: 'Default' },
      { id: 'gemini-4-neon', label: 'Gemini 4 Neon' },
      { id: 'gpt-5.3-codex', label: 'gpt-5.3-codex' },
      { id: 'anthropic/claude-sonnet-4-5', label: 'anthropic/claude-sonnet-4-5' }
    ]
  };
  assert.equal(formatModelLabel(provider, 'default'), 'Default');
  assert.equal(formatModelLabel(provider, 'gemini-4-neon'), 'Gemini 4 Neon');
  assert.equal(formatModelLabel(provider, 'gpt-5.3-codex'), 'GPT 5.3 Codex');
  assert.equal(formatModelLabel(provider, 'anthropic/claude-sonnet-4-5'), 'Anthropic / Claude Sonnet 4.5');
  assert.equal(formatModelLabel(provider, 'claude-haiku-4-5'), 'Claude Haiku 4.5');
});

test('[error] reconcileSelection: keeps valid provider/model and falls back when removed', () => {
  const providers = [
    { id: 'claude', available: true, models: [{ id: 'default' }, { id: 'sonnet' }] },
    { id: 'ollama', available: false, models: [{ id: 'default' }] },
    { id: 'demo', available: true, models: [{ id: 'slime-mini' }] }
  ];
  assert.deepEqual(reconcileSelection(providers, 'claude', 'sonnet'), {
    provider: 'claude',
    model: 'sonnet',
    changed: false
  });
  assert.deepEqual(reconcileSelection(providers, 'claude', 'deleted-model'), {
    provider: 'claude',
    model: 'default',
    changed: true
  });
  assert.deepEqual(reconcileSelection(providers, 'ollama', 'llama3.3:latest'), {
    provider: 'claude',
    model: 'default',
    changed: true
  });
});

test('[perf] formatting 20,000 model names is fast', () => {
  const t0 = performance.now();
  for (let i = 0; i < 20_000; i++) formatModelName(`claude-sonnet-${i % 9}-${i % 7}`);
  assert.ok(performance.now() - t0 < 1000);
});
