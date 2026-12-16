# Project map: slime-ai-pet
<!-- project-map: head=d8b88bc dirty=true files=241 generated=2026-12-16T16:16:08.717Z -->

## Stack
- Runtime: Node.js
- Languages: TypeScript (155), Markdown (46), JavaScript (11), HTML (4), CSS (1)
- Frameworks/tools: Electron, Vite, three.js, TypeScript, ESLint, Prettier

## Commands
- `dev`: `vite`
- `build`: `vite build && npm run build:main`
- `start`: `npm run build && electron .`
- `test`: `node scripts/run-tests.mjs`
- `test:live`: `node test/live/ask-mode.live.mjs`
- `pack`: `npm run build && electron-builder --dir`
- `dist`: `npm run build && electron-builder`
- `lint`: `eslint .`
- `lint:fix`: `eslint . --fix`
- `format`: `prettier --write .`

## Entry points
- dist-electron/main.cjs

## Tests
- 20 test file(s) in test, .
- Command: `node scripts/run-tests.mjs`

## Code style (from config)
- .prettierrc.json: semi=true, singleQuote=true, printWidth=120, trailingComma=none
- ESLint: eslint.config.mjs
- tsconfig.json

## Layout (files per folder)
src/ (157, ts/md/glb)
  renderer/ (94, ts/glb/html)
    scene/ (31, ts/tmp)
    components/ (15, ts)
    pages/ (11, ts)
    types/ (8, ts)
    models/ (7, glb/md)
    logic/ (5, ts)
    libs/ (4, ts)
    store/ (4, ts)
    context/ (2, ts)
    utils/ (2, ts)
  main/ (62, ts/md)
    services/ (27, ts/md)
    ipc/ (13, ts)
    types/ (9, ts)
    repositories/ (6, ts)
    libs/ (3, ts)
    preload/ (1, ts)
    utils/ (1, ts)
    validation/ (1, ts)
  shared/ (1, ts)
    types/ (1, ts)
.agents/ (29, md/txt/mjs)
  skills/ (29, md/txt/mjs)
    doc-workflow/ (10, md/txt/html)
    plan-build-verify/ (7, md/txt/html)
    test-matrix/ (7, md/txt/mjs)
    project-map/ (5, md/txt/mjs)
test/ (19, ts/mjs)
  unit/ (18, ts)
    helpers/ (1, ts)
  live/ (1, mjs)
docs/ (4, md)
scripts/ (4, mjs)
.github/ (2, md/yml)
  workflows/ (1, yml)
.cursor/ (1, mdc)
  rules/ (1, mdc)
Root files: skills-lock.json, tsconfig.test.json, .gitignore, .prettierignore, .prettierrc.json, AGENTS.md, ARCHITECTURE.md, CHANGELOG.md, CLAUDE.md, CODE_STYLE.md, DESIGN.md, FEATURE.md, GEMINI.md, README.md, ROADMAP.md, SECURITY.md, WORKFLOW.md, eslint.config.mjs, package-lock.json, package.json, tsconfig.base.json, tsconfig.json, tsconfig.main.json, tsconfig.renderer.json, vite.config.mjs

## Recently changed (45 days)
- electron/main.cjs (14)
- src/renderer/main.js (13)
- src/renderer/index.html (11)
- README.md (11)
- electron/cliRunner.cjs (10)
- src/renderer/styles.css (10)
- electron/preload.cjs (9)
- electron/database.cjs (6)
