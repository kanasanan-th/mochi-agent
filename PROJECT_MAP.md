# Project map: slime-ai-pet
<!-- project-map: head=62ae138 dirty=true files=309 generated=2026-12-17T05:40:08.707Z -->

## Stack
- Runtime: Node.js
- Languages: TypeScript (204), Markdown (58), JavaScript (14), HTML (4), CSS (1)
- Frameworks/tools: Electron, Vite, three.js, TypeScript, Playwright, ESLint, Prettier

## Commands
- `dev`: `vite`
- `build`: `vite build && npm run build:main`
- `start`: `npm run build && electron .`
- `test`: `node scripts/run-tests.mjs`
- `test:live`: `node --import tsx test/live/ask-mode.live.mjs`
- `pack`: `npm run build && electron-builder --dir`
- `dist`: `npm run build && electron-builder`
- `lint`: `eslint .`
- `lint:fix`: `eslint . --fix`
- `format`: `prettier --write .`

## Entry points
- dist-electron/main.cjs

## Tests
- 42 test file(s) in test/e2e, test, .
- Command: `node scripts/run-tests.mjs`

## Code style (from config)
- .prettierrc.json: semi=true, singleQuote=true, printWidth=120, trailingComma=none
- ESLint: eslint.config.mjs
- tsconfig.json

## Layout (files per folder)
src/ (185, ts/md/glb)
  renderer/ (110, ts/glb/html)
    scene/ (38, ts/tmp)
    components/ (18, ts)
    pages/ (11, ts)
    types/ (8, ts)
    models/ (7, glb/md)
    logic/ (6, ts)
    libs/ (5, ts)
    sandbox/ (4, ts)
    store/ (4, ts)
    context/ (2, ts)
    utils/ (2, ts)
  main/ (72, ts/md)
    services/ (35, ts/md)
    ipc/ (14, ts)
    types/ (9, ts)
    repositories/ (6, ts)
    libs/ (3, ts)
    validation/ (2, ts)
    preload/ (1, ts)
    utils/ (1, ts)
  shared/ (3, ts)
    types/ (2, ts)
.agents/ (45, md/txt/mjs)
  skills/ (45, md/txt/mjs)
    doc-workflow/ (10, md/txt/html)
    ui-ux-design/ (8, md/txt)
    plan-build-verify/ (7, md/txt/html)
    test-matrix/ (7, md/txt/mjs)
    project-map/ (5, md/txt/mjs)
    design-check/ (4, md/txt/mjs)
    doc-check/ (4, md/txt/mjs)
test/ (41, ts/cjs/mjs)
  unit/ (28, ts)
    helpers/ (1, ts)
  e2e/ (12, ts/cjs)
    helpers/ (3, ts/cjs)
  live/ (1, mjs)
docs/ (5, md)
scripts/ (4, mjs)
.github/ (2, md/yml)
  workflows/ (1, yml)
.cursor/ (1, mdc)
  rules/ (1, mdc)
Root files: skills-lock.json, .gitignore, .prettierignore, .prettierrc.json, AGENTS.md, ARCHITECTURE.md, CHANGELOG.md, CLAUDE.md, CODE_STYLE.md, DESIGN.md, FEATURE.md, GEMINI.md, README.md, ROADMAP.md, SECURITY.md, WORKFLOW.md, doc-check.config.json, eslint.config.mjs, package-lock.json, package.json, tsconfig.base.json, tsconfig.json, tsconfig.main.json, tsconfig.renderer.json, tsconfig.test.json

## Recently changed (45 days)
- CHANGELOG.md (17)
- README.md (14)
- src/renderer/styles.css (14)
- electron/main.cjs (14)
- src/renderer/main.js (13)
- PROJECT_MAP.md (11)
- src/renderer/index.html (11)
- AGENTS.md (10)
