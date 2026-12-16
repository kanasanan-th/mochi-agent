# Choosing a folder structure

## Rule 0: follow the project

If the repository already has a structure, use it, even if you would design it differently. Consistency beats cleverness. Propose a restructure only as its own approved step.

## When you must choose

Pick the simplest of these and say why.

- **By feature** (`orders/`, `billing/`, each with its own code, tests and docs): best when features are independent and teams own features. Scales better.
- **By layer** (`routes/`, `services/`, `models/`): fine for small apps; gets tangled as features grow.
- **Hybrid**: feature folders at the top, layers inside them.

## Principles

- One reason to change per module; a folder name says what it is for, not how it is built (`billing/`, not `utils2/`).
- Dependencies point one way: UI/entry points -> application logic -> domain -> infrastructure. Pure logic does not import I/O.
- Entry points are thin (parse input, call a function, print or return). Logic lives in importable modules so it can be tested without starting the app.
- Tests mirror the source tree (`src/a/b.js` -> `test/a/b.test.js`) or sit next to the file, following the project.
- Configuration, secrets and generated output are not mixed with source: `config/`, environment variables, `dist/` (ignored).
- Keep depth shallow (3-4 levels). Avoid catch-all folders (`utils`, `helpers`, `common`) unless the project already has them and keeps them small.
- Names: follow the language's norm (`snake_case` Python files, `kebab-case` or `camelCase` JS files as the project does). One naming style per folder.

## Typical roots

```
src/        application code
test/       tests (mirrors src/)
docs/       architecture, ADRs, runbooks
scripts/    developer tooling (not shipped)
config/     non-secret configuration
```

Add a short `README.md` to any folder whose purpose is not obvious from its name.
