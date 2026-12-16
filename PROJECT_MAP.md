# Project map: slime-ai-pet
<!-- project-map: head=e44d7f6 dirty=true files=123 generated=2026-12-16T15:08:26.904Z -->

## Stack
- Runtime: Node.js
- Languages: JavaScript (54), Markdown (46), HTML (4), CSS (1)
- Frameworks/tools: Electron, Vite, three.js, ESLint, Prettier

## Commands
- `dev`: `vite`
- `build`: `vite build`
- `start`: `npm run build && electron .`
- `test`: `node scripts/run-tests.mjs`
- `test:live`: `node test/live/ask-mode.live.mjs`
- `pack`: `npm run build && electron-builder --dir`
- `dist`: `npm run build && electron-builder`
- `lint`: `eslint .`
- `lint:fix`: `eslint . --fix`
- `format`: `prettier --write .`

## Entry points
- electron/main.cjs

## Tests
- 18 test file(s) in test
- Command: `node scripts/run-tests.mjs`

## Code style (from config)
- .prettierrc.json: semi=true, singleQuote=true, printWidth=120, trailingComma=none
- ESLint: eslint.config.mjs

## Layout (files per folder)
.agents/ (29, md/txt/mjs)
  skills/ (29, md/txt/mjs)
    doc-workflow/ (10, md/txt/html)
    plan-build-verify/ (7, md/txt/html)
    test-matrix/ (7, md/txt/mjs)
    project-map/ (5, md/txt/mjs)
src/ (25, js/glb/mjs)
  renderer/ (25, js/glb/mjs)
    models/ (7, glb/md)
electron/ (21, cjs/md)
  playbook/ (10, md/cjs)
    templates/ (9, md)
test/ (18, cjs/mjs)
  unit/ (17, cjs/mjs)
  live/ (1, mjs)
docs/ (4, md)
scripts/ (3, mjs)
.github/ (2, md/yml)
  workflows/ (1, yml)
.cursor/ (1, mdc)
  rules/ (1, mdc)
Root files: .prettierignore, .prettierrc.json, AGENTS.md, ARCHITECTURE.md, CHANGELOG.md, CLAUDE.md, CODE_STYLE.md, DESIGN.md, FEATURE.md, GEMINI.md, ROADMAP.md, SECURITY.md, WORKFLOW.md, eslint.config.mjs, skills-lock.json, .gitignore, README.md, package-lock.json, package.json, vite.config.mjs

## Recently changed (45 days)
- electron/main.cjs (12)
- src/renderer/main.js (11)
- README.md (10)
- src/renderer/index.html (9)
- src/renderer/styles.css (9)
- electron/cliRunner.cjs (8)
- electron/preload.cjs (7)
- src/renderer/icons.js (4)
