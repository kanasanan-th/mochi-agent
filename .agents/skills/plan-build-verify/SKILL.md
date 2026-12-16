---
name: plan-build-verify
description: Run a feature or refactor as three gated phases - write an architecture plan first (requirements, folder structure, module boundaries, interfaces, decisions, risks, test strategy) and get it approved, then implement in small verified steps with good folder structure and the project's own code style, then run the quality gates (format, lint, type check, tests, build) and finish against a Definition of Done. Use when asked to implement, build, add, refactor or migrate something non-trivial, to "plan before coding", "design the architecture", "set up the folder structure", or "make sure it is done properly". Thai triggers - "วางแผนก่อนลงมือ", "ออกแบบ architecture", "วาง folder structure", "implement ฟีเจอร์", "refactor". Not for one-line fixes or questions.
license: MIT (see LICENSE.txt)
compatibility: Needs Node.js 18+ for scripts/verify.mjs. Works in any agent that can run shell commands and edit files; plan approval needs a person to answer.
metadata:
  version: "1.0"
  category: implementation-workflow
---

# Plan, build, verify

Three phases. Do not start a phase until the one before it is done. Skip phase 1's full document only for small changes (see "Sizing").

## Sizing

- **Small** (one file or function, clear spec): write a 3-line plan in your reply (what, where, how to check), then go to phase 2.
- **Medium/large** (new module, several files, new dependency, data or API change, refactor): do the full phase 1.

## Phase 1 - Plan (read and think, change no source files)

1. If the project has `AGENTS.md` and `WORKFLOW.md`, read them first and follow their steps and rules; where they are stricter than this skill, they win. Then understand the project. If a `PROJECT_MAP.md` exists use it, otherwise use the `project-map` skill if available, otherwise skim the layout and the most relevant 2-3 files. Note the existing conventions.
2. Write the plan from [assets/architecture-plan.html](assets/architecture-plan.html) (or a Markdown version of the same headings) with these parts: goal and non-goals, requirements and constraints, proposed folder structure, modules and their one-sentence responsibilities, interfaces (inputs, outputs, errors), data flow, decisions with alternatives rejected, risks, test strategy, ordered step list. Use [references/architecture-template.md](references/architecture-template.md) for what each part must contain.
3. Choose the folder structure with [references/folder-structure.md](references/folder-structure.md): follow the structure the project already has; only propose a new one when there is none.
4. Show the plan and **ask the person to approve or change it**, using your agent's question tool if it has one, otherwise a plain question. Do not edit source files before approval. List the open questions at the end of the plan; do not guess answers to them.

## Phase 2 - Build (small verified steps)

For each step in the approved list:

1. Make the smallest change that completes the step. Match the project's formatting and naming; do not reformat unrelated code (see [references/code-style.md](references/code-style.md)).
2. Put new code where the plan says. Keep modules small and single-purpose; keep I/O at the edges and logic in pure functions.
3. Write or update the test for the step as you go (use the `test-matrix` skill for the full set of cases when the step is done).
4. Run the fast check for that step (the single test file, or `node scripts/verify.mjs --only lint,typecheck`).
5. Checkpoint: commit or note the files changed, so a bad step can be undone alone.
6. If reality contradicts the plan (a missing API, a wrong assumption), stop, update the plan, and tell the person what changed and why. Do not silently drift.

## Phase 3 - Verify

1. Run all gates: `node scripts/verify.mjs`. Run `node scripts/verify.mjs --help` for options. It only runs commands the project declares, prints failures only, and exits 1 on any failure.
2. Fix failures at the cause. After 3 failed attempts on the same failure, stop and report what you tried; do not loop.
3. If the script reports no gates (exit 3), say so and propose adding `lint` and `test` scripts, instead of claiming the code is verified.
4. Check the Definition of Done below and report each item as done, not applicable, or not done, with the reason.

## Definition of Done

- [ ] Behaviour matches the approved plan (or the plan was updated and approved)
- [ ] New logic has tests for normal, edge and error cases (see `test-matrix`)
- [ ] All available gates pass (`verify.mjs` exit 0), or the missing gates are named
- [ ] No unrelated files changed; no leftover debug code, TODOs without owners, or commented-out code
- [ ] Docs updated where behaviour, commands or structure changed (README, config notes)
- [ ] Security-relevant input (files, paths, commands, URLs, model output) is validated; no secrets in code or logs
- [ ] A short summary tells the person what changed, how it was checked, and what is left

## Final report format

Changes (files and one line each) - How verified (commands and results) - Not done or risks - Suggested next step.
