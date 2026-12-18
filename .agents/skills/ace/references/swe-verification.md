# Software Engineering Specialization & Verification Ladder

Use this reference whenever a task modifies or diagnoses source code, APIs, schemas, databases, build pipelines, or infrastructure.

## Pre-Change Inspection Protocol

Before editing any file:

1. **Environment & scripts:** Read the project's manifest (`package.json`, `pyproject.toml`, `Cargo.toml`, `Makefile`, etc.) and any agent instructions (`AGENTS.md`, `WORKFLOW.md`, `SECURITY.md`) to know exact build, lint, typecheck, and test commands.
2. **Architecture & conventions:** Inspect 1–2 neighboring files in the same module to match naming, error handling, typing, formatting, and layering rules.
3. **Impact surface:** Locate callers, exported types, configs, and existing tests for the target component before changing signatures or behavior.

## Minimal-Change Rules

- Edit only what is required to satisfy the acceptance criteria.
- Preserve existing public interfaces unless a breaking change is explicitly requested and approved.
- Do not rewrite working modules or reformat unrelated lines.
- Keep logic cleanly separated from I/O where the codebase follows that pattern.

## Verification Ladder (Risk-Scaled)

Run the highest applicable rung(s) available in the project — never skip a rung that is fast and available:

| Rung | Check | What It Catches |
| --- | --- | --- |
| 1 | **Syntax & Format** | Parse errors, broken markup, style/formatter drift |
| 2 | **Static Analysis / Lint** | Unused vars, unsafe patterns, rule violations |
| 3 | **Type Checking** | Contract mismatches, nullability bugs, broken callers |
| 4 | **Targeted Unit Tests** | Logic bugs and edge cases in modified modules |
| 5 | **Integration / Regression Tests** | Cross-module breakage and unintended side effects |
| 6 | **Build / Bundle Verification** | Packaging, bundling, missing imports, asset errors |
| 7 | **Runtime / Smoke Check** | Startup crashes, runtime config errors, actual behavior |

### Anti-Assumption Rules

- **Never assume code is correct because it looks right.** Always run the relevant check.
- **Never assume a passing build proves the app works.** Compilation does not test runtime logic, error paths, or integrations.
- **Never weaken or delete a failing test to make a check pass.** Fix the underlying defect unless the specification intentionally changed (and confirm that change).
- **Inspect actual error logs and stack traces.** Do not guess root causes from exit codes alone.

## Destructive & High-Impact Operation Gate

Require explicit user confirmation and a documented rollback path before:

- Deleting user data, directories, branches, or database records/tables.
- Running irreversible schema migrations or production infrastructure changes.
- Overwriting configuration, lockfiles, or secrets outside the requested scope.
- Modifying security boundaries, auth logic, or permission policies.
