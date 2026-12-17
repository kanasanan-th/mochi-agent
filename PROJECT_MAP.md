# Project map: slime-ai-pet
<!-- project-map: head=cec98ed dirty=true files=299 generated=2026-12-17T05:26:43.493Z -->

## Stack
- Runtime: Node.js
- Languages: TypeScript (194), Markdown (58), JavaScript (14), HTML (4), CSS (1)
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
- 38 test file(s) in test, test/e2e, .
- Command: `node scripts/run-tests.mjs`

## Code style (from config)
- .prettierrc.json: semi=true, singleQuote=true, printWidth=120, trailingComma=none
- ESLint: eslint.config.mjs
- tsconfig.json

## Layout (files per folder)
src/ (179, ts/md/glb)
  renderer/ (107, ts/glb/html)
    scene/ (38, ts/tmp)
    components/ (16, ts)
    pages/ (11, ts)
    types/ (8, ts)
    models/ (7, glb/md)
    libs/ (5, ts)
    logic/ (5, ts)
    sandbox/ (4, ts)
    store/ (4, ts)
    context/ (2, ts)
    utils/ (2, ts)
  main/ (70, ts/md)
    services/ (34, ts/md)
    ipc/ (13, ts)
    types/ (9, ts)
    repositories/ (6, ts)
    libs/ (3, ts)
    validation/ (2, ts)
    preload/ (1, ts)
    utils/ (1, ts)
  shared/ (2, ts)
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
test/ (37, ts/cjs/mjs)
  unit/ (25, ts)
    helpers/ (1, ts)
  e2e/ (11, ts/cjs)
    helpers/ (3, ts/cjs)
  live/ (1, mjs)
docs/ (5, md)
scripts/ (4, mjs)
.github/ (2, md/yml)
  workflows/ (1, yml)
.cursor/ (1, mdc)
  rules/ (1, mdc)
Root files: doc-check.config.json, skills-lock.json, .gitignore, .prettierignore, .prettierrc.json, AGENTS.md, ARCHITECTURE.md, CHANGELOG.md, CLAUDE.md, CODE_STYLE.md, DESIGN.md, FEATURE.md, GEMINI.md, README.md, ROADMAP.md, SECURITY.md, WORKFLOW.md, eslint.config.mjs, package-lock.json, package.json, tsconfig.base.json, tsconfig.json, tsconfig.main.json, tsconfig.renderer.json, tsconfig.test.json

## Recently changed (45 days)
- CHANGELOG.md (16)
- electron/main.cjs (14)
- src/renderer/styles.css (13)
- README.md (13)
- src/renderer/main.js (13)
- src/renderer/index.html (11)
- PROJECT_MAP.md (10)
- electron/cliRunner.cjs (10)
