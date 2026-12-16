---
name: project-map
description: Build or refresh a compact, token-budgeted map of a codebase (stack, commands, entry points, tests, code-style rules, folder layout, recent churn) before starting work, so the agent does not explore file by file. Use when starting a task in an unfamiliar or large repo, onboarding to a project, asked to "understand the project", "map the repo", "summarize the codebase", "what is the code style", or when a task would otherwise need broad searching. Thai triggers - "ทำความเข้าใจโปรเจกต์", "สำรวจ repo", "สรุปโครงสร้างโปรเจกต์", "code style ของโปรเจกต์". Not for explaining one specific function or file.
license: MIT (see LICENSE.txt)
compatibility: Needs Node.js 18+. Uses git when the folder is a repository (optional). Works in any agent that can run a shell command and read files.
metadata:
  version: "1.0"
  category: project-understanding
---

# Project map

Goal: give yourself (and the next agent) the shape of the project in ~2k tokens, instead of spending tens of thousands exploring. Everything below is computed locally from file names and small config files, so it costs no model tokens.

## 1. Get the map

1. Look for an existing map first: `PROJECT_MAP.md` at the project root (or the path the user names).
2. If it exists, check it is still accurate:
   `node scripts/project_map.mjs --check PROJECT_MAP.md`
   - exit 0: use it as is.
   - exit 3: it is stale. Regenerate it (step 3).
3. If it does not exist or is stale, generate it:
   `node scripts/project_map.mjs --output PROJECT_MAP.md`
   Add `--max-depth 4` for monorepos, `--budget-tokens 4000` when the project is big. Run `node scripts/project_map.mjs --help` for all options.
4. Read the map once. Do not re-read it every turn.

Paths in this file are relative to this skill's folder. If the script is not found, locate this skill's directory first.

## 2. Use it to stay cheap

Follow the order in [references/token-saving.md](references/token-saving.md): map, then search by name or symbol, then read only the line ranges you need. Read the reference when you are about to open more than two files, or when a task spans several folders.

## 3. Turn the style section into rules

The "Code style" section lists the configs the project already has. Treat them as the source of truth for formatting and naming: match them, do not invent new conventions. If the section is empty or thin, read [references/conventions.md](references/conventions.md) to infer conventions from 3-5 representative files, and write them down in the map under "Conventions" (max 10 bullets) so they survive across sessions.

## 4. Keep it honest

- The map is a starting point, not proof. Verify a claim against the code before you rely on it for a change.
- After a large refactor (moved folders, new framework, new test setup), regenerate the map and keep the "Conventions" bullets you added.
- Sensitive files (`.env*`, keys, credentials) are neither opened nor listed; only their count appears. Never paste secrets into the map.

## Done when

- A map exists, `--check` exits 0, and it is under the token budget.
- You can name the run, test and lint commands and the entry points without opening any file.
