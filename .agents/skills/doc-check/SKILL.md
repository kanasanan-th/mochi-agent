---
name: doc-check
description: Re-check that project documents match the code - finds file and folder paths the docs mention that no longer exist, npm scripts the docs or CI mention that are missing from package.json, feature-table rows marked done with no matching test, broken relative links, docs that were not touched when source files changed, and old names left after a rename. Use when the user asks to verify, recheck or audit documentation against the implementation, after a refactor or rename, before a release, or when documents may be stale. Thai triggers - "ตรวจเอกสารตรงกับโค้ดไหม", "เอกสารล้าสมัยไหม", "เช็ค doc", "recheck เอกสาร", "เอกสารไม่ตรงกับที่ implement". Not for judging how well a document is written, and not for generating documentation.
license: MIT (see LICENSE.txt)
compatibility: Needs Node.js 18+ to run scripts/doc_check.mjs; the --git option needs git on the PATH. Reads files only; it never edits them.
metadata:
  version: "1.0"
  category: documentation
---

# Doc check

Documents go stale the moment code moves. A script finds the mechanical drift (a path that does not exist, a script that is not in `package.json`, a "done" feature with no test), so a person can spend their time on the judgement calls: is the sentence still true?

## Workflow

1. **Run it** from the project root:
   `node .agents/skills/doc-check/scripts/doc_check.mjs` (add `--git` to also compare what changed in git with the documents). `--help` lists options (`--docs`, `--ignore`, `--feature-doc`, `--format json`, `--fail-on error|warn|none`).
2. **Triage by severity.**
   - **error**: a path, link or npm script the document names does not exist.
   - **warn**: probably stale (a "done" feature row with no test that matches its name; source changed but no document did; an old name still in use).
   - **info**: things to glance at (paths with placeholders it could not check).
3. **Fix the document, not the check.** Update the path or name, or delete the stale sentence. If the path is correct but only exists after a build or install, add it to `--ignore` (or to the ignore list in `doc-check.config.json`) and say why.
4. **Read the sentences around each finding.** A fixed path can still sit in a sentence that is no longer true (a table row describing a module that was split). The script cannot see that.
5. **Update the change record** (`CHANGELOG.md`) and the feature list when behaviour changed (the project's rules require it).
6. **Re-run** until only accepted items remain, and report what you changed and what you accepted.

## What it checks

| Check | Level | Meaning |
| --- | --- | --- |
| `path-missing` | error | A path in backticks (`src/a/b.ts`, `docs/x.md`) that does not exist. Paths with `*`, `{`, `<`, `...`, a URL, or under an ignored area are skipped |
| `link-broken` | error | A relative Markdown link (link text followed by a relative path) whose target file does not exist |
| `npm-script-missing` | error | `npm run X` / `npm test`-style commands in docs or CI that `package.json` does not define |
| `feature-no-test` | warn | A row marked `done` in the feature table whose success-criteria text names no test, or names one that no test file matches |
| `doc-not-updated` | warn | (with `--git`) source files changed in the working tree or since a ref, but no document changed |
| `stale-name` | warn | A name that a commit renamed or removed is still used in a document (needs `--git`; compares old and new file names in the diff) |

Details and limits: [references/checks.md](references/checks.md).

## Rules

- Read-only. It reports; you fix.
- History is allowed to mention the past: `CHANGELOG.md` is ignored for path checks by default.
- Do not weaken a check to make it pass; either the document or the code is wrong, or the path really is generated (then ignore it, in writing).
