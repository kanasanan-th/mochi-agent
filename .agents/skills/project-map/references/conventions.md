# Inferring conventions when no style config exists

Sample 3-5 files: the most recently changed source file, an older one in the same folder, and the nearest test. For each, note:

- **Formatting**: indent (tabs or N spaces), quotes, semicolons, line length, trailing commas, line endings.
- **Naming**: files (`kebab-case`, `snake_case`, `PascalCase`), functions, constants, test names.
- **Structure**: one export per file or many; where types and constants live; how modules import each other (relative or alias).
- **Errors**: throw vs return result, custom error classes, where errors are logged.
- **Tests**: framework, file placement (`test/` mirror or next to source), naming (`*.test.*`), fixtures.
- **Comments and docs**: JSDoc/docstrings present or not, language of comments.

Write at most 10 bullets as "Conventions" in the map. Only write a rule you saw in at least two files. If the samples disagree, say so and pick the most recent file's style.

When a formatter exists (Prettier, ruff, gofmt, rustfmt), do not hand-format: run it.
