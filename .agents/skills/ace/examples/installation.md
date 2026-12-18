# Installing & Activating ACE

## 1. Project-Local Installation (Recommended for Teams)

Place the `ace/` directory inside `.agents/skills/`:

```text
.agents/skills/ace/
├── SKILL.md
├── LICENSE.txt
├── references/
│   ├── execution-engine.md
│   ├── anti-failure-guardrails.md
│   └── swe-verification.md
└── examples/
    ├── scenarios.md
    └── installation.md
```

Agents that automatically discover `.agents/skills/` (Antigravity, Codex, Mochi) will load `ace`'s name and description automatically via progressive disclosure.

## 2. Syncing to Other Agents in This Repository

Use the repository's skill sync script to mirror `.agents/skills/ace/` to other agent directories:

```bash
# Sync to Claude Code (.claude/skills/ace)
npm run skills:sync

# Or sync to multiple agents at once
node scripts/sync-skills.mjs --to claude,gemini,opencode,cursor
```

## 3. Global Installation (Machine-Local Across All Projects)

Copy the `ace/` folder into your user-level skills directory:

- **Antigravity:** `~/.gemini/config/skills/ace/`
- **Shared Agent Skills:** `~/.agents/skills/ace/`

## 4. Validating the Installation

Run the repository skill validator to confirm frontmatter, line budget, and relative links:

```bash
npm run skills:validate
```

Expected output: `All skills in <path>/.agents/skills are valid.`

## 5. Activating ACE in Conversation

- **Automatic activation:** The agent activates `ace` when a prompt matches its description (multi-step, technical, high-impact, or verification-critical tasks).
- **Explicit activation:** Mention *"use the ACE skill"* or invoke `/ace` (in agents supporting skill slash-invocation).
- **Mode override:** You can optionally specify a mode directly, e.g., *"Use ACE in HIGH-RELIABILITY mode for this migration."*
