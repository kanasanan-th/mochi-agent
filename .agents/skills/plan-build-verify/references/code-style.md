# Code style and review habits

## Order of authority

1. The project's formatter and linter configs (Prettier, ESLint, ruff, gofmt, rustfmt, `.editorconfig`). Run the tool; do not hand-format.
2. Existing code in the same folder.
3. The language's community norm.
4. Your preference. Last.

## Habits that make code easy to maintain

- Names say intent (`retryCount`, `isExpired`), not type or abbreviation. Booleans read as yes/no questions.
- Functions do one thing and stay short enough to read without scrolling; early returns instead of deep nesting.
- Prefer pure functions and explicit inputs; avoid hidden global state and mutation of arguments.
- Handle errors where you can do something about them; add context when rethrowing; never swallow silently.
- Validate input at the boundary (files, network, user input, model output) and trust it inside.
- Comments explain why, not what. Delete commented-out code.
- No magic numbers or strings: name them as constants near where they are used.
- Public functions get a short doc comment: purpose, inputs, outputs, errors.
- Keep changes focused: one concern per commit; do not mix refactors with behaviour changes.

## Self-review before reporting done

Read your own diff as a reviewer: unused imports and variables, accidental debug output, missing error paths, duplicated logic that already exists elsewhere, inconsistent naming, files that did not need to change.
