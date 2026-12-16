import js from '@eslint/js';
import globals from 'globals';
import prettier from 'eslint-config-prettier';

// Flat config. Three kinds of source live here:
//   renderer (browser, ES modules)   src/renderer/**
//   Electron main side (CommonJS)    electron/**, test/**/*.cjs
//   tooling (Node, ES modules)       scripts/**, *.mjs, skill scripts
export default [
  {
    ignores: [
      'dist/**',
      'release/**',
      'node_modules/**',
      '.claude/**',
      '.agents/skills/upsert-skills/**',
      'src/renderer/models/**'
    ]
  },
  js.configs.recommended,
  {
    rules: {
      'no-unused-vars': [
        'error',
        {
          args: 'after-used',
          argsIgnorePattern: '^_',
          varsIgnorePattern: '^_',
          caughtErrors: 'none',
          ignoreRestSiblings: true
        }
      ],
      'prefer-const': 'error',
      'no-var': 'error',
      eqeqeq: ['error', 'always', { null: 'ignore' }],
      // Security: no dynamic code execution (OWASP A05 injection).
      'no-eval': 'error',
      'no-implied-eval': 'error',
      'no-new-func': 'error',
      'no-throw-literal': 'error',
      'no-empty': ['error', { allowEmptyCatch: true }]
    }
  },
  {
    files: ['src/renderer/**/*.{js,mjs}'],
    languageOptions: { sourceType: 'module', globals: { ...globals.browser } }
  },
  {
    files: ['electron/**/*.cjs', 'test/**/*.cjs'],
    languageOptions: { sourceType: 'commonjs', globals: { ...globals.node } }
  },
  {
    files: ['**/*.mjs', 'scripts/**/*.js'],
    ignores: ['src/renderer/**'],
    languageOptions: { sourceType: 'module', globals: { ...globals.node } }
  },
  // Tests use node:test and may be browser-free ES modules too.
  {
    files: ['test/**/*.mjs'],
    languageOptions: { sourceType: 'module', globals: { ...globals.node } }
  },
  prettier
];
