---
name: test-matrix
description: Design and write a complete automated test suite after implementing code - normal, boundary/edge, invalid-input, error-handling, performance (time/memory budgets) and security cases mapped to OWASP Top 10:2025 and, for code that calls an LLM or agent, the OWASP Top 10 for LLM Applications 2025 - then check coverage by category. Use when code has just been implemented or changed, or when asked to "write tests", "make a test plan", "cover edge cases", "add error and security tests", "test performance", "check OWASP", or to review test completeness. Thai triggers - "เขียนเทส", "ชุดเทส", "ครอบคลุมเคส", "เทส security", "OWASP", "เทส performance". Not for debugging a single failing test or for manual penetration testing.
license: MIT (see LICENSE.txt)
compatibility: Needs Node.js 18+ to run scripts/test_matrix.mjs; tests themselves use the project's own framework. Security tests are for the user's own code in a local or test environment only.
metadata:
  version: "1.0"
  category: testing
---

# Test matrix

**Project override:** if the project's AGENTS.md says not to write security tests (Mochi does: antivirus software flags attack-style tests as malware), skip the `[sec:*]` and `[llm:*]` categories entirely, run `verify` without `--security`/`--llm`, and cover those risks with defensive code and review instead. Everything else below still applies.

Write tests from a matrix, not from memory: every unit gets the same six kinds of cases, and security cases are chosen by what the code actually does. The matrix and the coverage check run locally, so they cost no model tokens.

## Workflow

1. **Find the project's test setup**: framework, where tests live, naming, how to run one file and all (use `PROJECT_MAP.md` or the `project-map` skill if available). Match it; do not add a second framework.
2. **Print the matrix** for the changed code:
   `node scripts/test_matrix.mjs plan --changed` (or name files: `plan src/api/upload.js`). Run with `--help` for options. Each file gets the four core categories plus the strongest security items, with the evidence that triggered each ("seen: exec, spawn").
3. **Check each suggestion against the code.** The detection is heuristic: drop items that do not apply (say why in one line), keep the rest. Add cases the script cannot know (business rules, domain limits).
4. **Write the tests**, smallest first, each with a **tagged title**: `[happy]` `[edge]` `[error]` `[perf]` `[sec:A05]` `[llm:LLM01]`. Example: `test('[error] rejects a negative quantity with a clear message', ...)`.
5. **Run the tests**, fix test bugs, and keep failures that reveal real bugs: report those bugs instead of weakening the test.
6. **Check coverage by category**:
   `node scripts/test_matrix.mjs verify --tests test --security A01,A05 --llm LLM01` (list the ids that apply). Exit 1 means a required category has no test: write it, or state why it does not apply.
7. Report: tests added per category, bugs found, items skipped with reasons, and what still needs a human (e.g. a real pentest).

## The six categories

| Tag | What to cover | Details |
| --- | --- | --- |
| `[happy]` | The documented normal path, each main option | - |
| `[edge]` | Empty, one, max, max+1, zero, negative, unicode, very long, duplicates, ordering, time zones, concurrency of two | - |
| `[error]` | Invalid input, missing file, failed network or process, timeout, partial failure; check the message and that no partial state remains | [references/error-cases.md](references/error-cases.md) |
| `[perf]` | A time and/or memory budget on a realistic large input; scaling check (2x input is not 4x time) | [references/performance.md](references/performance.md) |
| `[sec:A01..A10]` | Abuse cases from OWASP Top 10:2025 | [references/owasp-top10-2025.md](references/owasp-top10-2025.md) |
| `[llm:LLM01..10]` | Abuse cases for code that sends prompts to a model, uses model output, or gives a model tools | [references/owasp-llm-top10-2025.md](references/owasp-llm-top10-2025.md) |

Read a reference when the matrix lists an id from it, not before.

## Rules for good tests

- One behaviour per test; the title says the behaviour and the tag says the category.
- Arrange-act-assert; assert the outcome (value, error type and message, state), not the implementation.
- Deterministic: fix clocks, random seeds and ordering; no real network or external services (use fakes); temp folders cleaned up.
- Test the contract at the public boundary first; add internal tests only for tricky logic.
- Security tests prove the attack is refused **and** that normal input still works.
- Performance tests use generous but real budgets and run on a fixed input size; mark them so they can run separately if slow.
- Never put real secrets, real personal data or live endpoints in tests; use obvious fakes.
- Do not weaken or delete a failing test to get green.

## Done when

- `verify` exits 0 for the categories that apply, or each gap is justified in the report.
- The full suite passes and is repeatable (run it twice).
- Every security item the matrix listed is either tested or explained.
