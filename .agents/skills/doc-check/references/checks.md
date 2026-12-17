# Checks in detail

## Which documents
By default: every `*.md` in the project root and in `docs/`, plus `.github/*.md`, the `.github/workflows/*.yml` files (for npm scripts only) and the agent pointer files (`CLAUDE.md`, `GEMINI.md`, `.cursor/rules/*.mdc`). Override with `--docs a.md --docs b.md`. `CHANGELOG.md` and `PROJECT_MAP.md` are skipped for path checks (history and generated churn lists mention old paths on purpose).

## Paths (`path-missing`)
- Looks at inline code (`` `like/this.ts` ``) and fenced code lines that start with a folder name from the project (top-level folders are discovered from the file system).
- A candidate is a string with a `/` or a known file extension, no spaces, no `://`, and a first segment that is a real top-level entry of the project (or a name ending in a known extension such as `.md`, `.ts`, `.mjs`, `.json`, `.css`).
- Skipped: globs (`*`), brace sets (`{a,b}`), placeholders (`<name>`, `...`, `x.y.z`), URLs, absolute paths, home paths (`~/`), anything inside an ignore pattern (`--ignore dist/` etc.), and generated folders (`node_modules`, `dist`, `dist-electron`, `release`, `.git`).
- A path ending in `/` must be a directory; a path with an extension must be a file.
- Tree drawings in fenced blocks (indented names with trailing comments) are read line by line: the first token of each line is treated as a name relative to the nearest folder line above only when it is written as a full path. Pure drawings of nested names are not checked (they carry no full paths).

## Links (`link-broken`)
Relative Markdown links `[text](path#anchor)`; the anchor is not checked, only the file. `http(s):`, `mailto:` and `#anchor`-only links are skipped.

## npm scripts (`npm-script-missing`)
`npm run NAME` and `npm NAME` for the built-ins (`test`, `start`, `install`...) are read in documents and workflow files and compared with `package.json` `scripts`. `npm install`, `npm ci`, `npm audit`, `npm i`, `npm pack`, `npm publish`, `npm version`, `npm init` are not scripts and are ignored. Scripts with `:` (`test:e2e`) are matched whole.

## Feature table (`feature-no-test`)
The feature document (default `FEATURE.md`) is read as a Markdown table. A row whose status cell is exactly `done` is checked: the last cell (success criteria) must name at least one test, written as a word after `test`, `เทส` or in backticks next to it, and a test file (`*.test.*`, `*.spec.*`, `*.e2e.*`) must exist whose name contains that word (compared without case, dashes, underscores and dots). Examples that pass: "เทส `cliRunner`" with `cli-runner.test.ts`; "`npm run skills:validate` + เทส" is accepted when it names a runnable command. Rows with no names at all give a warning.

## Git (`doc-not-updated`, `stale-name`) with `--git`
- `doc-not-updated`: files under the source folders (`src/`, `electron/`, `lib/`, `app/`, `server/`) changed in the working tree (`git status --porcelain`), or since `--since REF` (default: working tree only), while no `.md` file changed.
- `stale-name`: from `git diff --name-status -M` (renames) and deletions, the old base names (without extension, longer than 4 characters) that still appear inside backticks in a document are reported. Common words are skipped.

## Limits
It cannot tell that a sentence is outdated when every name in it still exists. It trusts the folder names it discovers. It reads only Markdown, YAML workflow files and `package.json`.
