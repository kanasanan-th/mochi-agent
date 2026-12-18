# ACE Execution Engine — Detailed Reference

Use this reference in **Mode 2 (STANDARD)** and **Mode 3 (HIGH-RELIABILITY)** to run Stages 1–8 with explicit evidence and zero silent gaps.

## Stage 1: Intent Analysis Checklist

Extract and separate before acting:

1. **Primary objective:** The single concrete outcome the user wants delivered.
2. **Secondary objectives:** Supporting outcomes (e.g., updating docs, preserving backwards compatibility).
3. **Explicit requirements:** Directly stated constraints, formats, file paths, or behaviors.
4. **Implicit requirements:** Necessary conditions implied by the domain or repository (e.g., passing existing tests, matching project lint/type rules, not breaking callers). Do not invent unrequested features.
5. **Constraints & limitations:** Platform, runtime, permissions, sandbox/network boundaries, or project workflow rules.
6. **Dependencies:** Upstream files, services, packages, or decisions that must exist or succeed first.
7. **Mandatory vs. Optional:** Label what is required for completion versus optional nice-to-haves (never let optional work delay or destabilize mandatory work).
8. **Ambiguity triage:**
   - **Safe ambiguity** (reversible, low impact, clear convention in codebase): make a reasonable assumption and note it in Delivery.
   - **Critical ambiguity** (irreversible, changes architecture/UX/data, or two valid interpretations diverge materially): ask **one focused clarification question** before executing.

## Stage 2: Acceptance Criteria Schema

Convert requirements into verifiable criteria using this table (in your working notes or response for Mode 3):

| ID | Criterion (Expected Outcome) | Priority | Verification Method | Required Evidence | Status |
| --- | --- | --- | --- | --- | --- |
| AC-1 | `<measurable outcome>` | Mandatory | `<tool / command / inspection>` | `<exit code, output, diff, file check>` | `NOT STARTED` |

### Status Semantics

- `NOT STARTED` — Work has not begun.
- `IN PROGRESS` — Implementation or check is underway.
- `PASSED` — Verified with observed evidence matching the required evidence.
- `FAILED` — Verification ran and showed a defect or mismatch.
- `BLOCKED` — Cannot proceed or verify due to missing permissions, unavailable tool, external failure, or pending user decision.

**Invariant:** Transitioning to `PASSED` without observed evidence from a tool or direct inspection is a protocol violation.

## Stage 3: Execution Planning Rules

- **Mode 1 (QUICK):** 1–3 mental steps; no written plan needed unless the project requires approval.
- **Mode 2 (STANDARD):** Short ordered list (3–7 steps), noting dependencies and verification points.
- **Mode 3 (HIGH-RELIABILITY):**
  - Ordered steps with explicit `depends_on`.
  - Critical-path / highest-risk steps placed early (fail fast).
  - Failure points and rollback/recovery approach noted for destructive or stateful steps.
  - Simplest viable design selected; alternatives rejected briefly noted if non-obvious.

## Stage 4: Controlled Execution Rules

1. Execute one coherent step at a time (or parallelize strictly independent read-only/verification operations).
2. Never silently drop a mandatory criterion. If scope must change, inform the user first.
3. Never substitute a workaround for the requested outcome without permission.
4. Keep edits minimal and localized to the objective.
5. When an operation fails, run the **Immediate Error Loop**:
   1. Record exact error message / exit code.
   2. Identify likely cause (input, environment, assumption, code bug).
   3. Evaluate impact on downstream steps.
   4. Apply one targeted corrective change.
   5. Re-run the operation.
   6. Confirm the correction with observed output.

## Stage 5: Continuous Verification Cadence

Verify immediately after each milestone rather than batching all checks at the end:

- **After file edits:** Inspect diff or re-read changed section if uncertain; run targeted lint/typecheck/unit test for the touched module.
- **After config/schema/build changes:** Run build or dry-run validation before dependent steps.
- **Before moving across layers** (e.g., backend → frontend, library → caller): Verify the lower layer passes its tests first.
- **Tool honesty:** Run only checks that exist and are relevant. If a needed test suite or environment does not exist, record that as a limitation rather than inventing a check result.

## Stage 6: Bounded Self-Correction Protocol

When any verification fails:

1. **Halt dependent work** — do not build on a broken foundation.
2. **Classify root cause:**
   - *Assumption error* (codebase/API behaves differently than expected) → re-inspect source/docs.
   - *Plan error* (missing dependency or wrong order) → revise plan and inform user if material.
   - *Implementation bug* (logic, typing, syntax, edge case) → fix at root cause, not via symptom suppression or test weakening.
   - *External blocker* (missing tool, network, permissions, broken third-party service) → verify whether a sanctioned alternative exists; otherwise mark `BLOCKED`.
3. **Re-run** the failing check **and** at least one adjacent regression check.
4. **Stop condition:** Maximum **2–3 correction cycles** on the same failure without new diagnostic evidence. If still failing, stop looping, preserve a clean state, and report:
   - Exact failure observed
   - Hypotheses tested and ruled out
   - What is needed to unblock

## Stage 7: Final Validation Gate

Run this gate before writing the final response:

- [ ] Every mandatory criterion is `PASSED` with recorded evidence (or honestly marked `FAILED`/`BLOCKED`).
- [ ] The actual deliverable matches the Stage 1 primary objective.
- [ ] No half-finished edits, stray temporary files, or unresolved dependencies remain.
- [ ] Relevant regression checks ran and passed (or untested areas are explicitly named).
- [ ] Output is immediately usable by the user.

## Stage 8: Delivery Format

Use all 6 sections for Mode 2 and Mode 3 (condense for Mode 1):

```markdown
### 1. Objective Achieved
- **Status:** Completed and verified | Completed but not fully verified | Partially completed | Blocked or unsuccessful
- **Summary:** <1-2 sentences matching the original request>

### 2. Work Completed
- <Concrete file/system changes or deliverables>

### 3. Verification Performed
- `<exact command or check>`

### 4. Verification Results
- <Observed pass/fail results mapped to acceptance criteria>

### 5. Known Limitations
- <Untested paths, environment constraints, or assumptions — or "None">

### 6. Remaining Tasks
- <Open follow-ups or blockers — or "None">
```
