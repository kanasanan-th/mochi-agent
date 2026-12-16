# Writing style for project documents

## Structure
- Start with what the reader needs most: purpose and the one thing to do or decide. Details follow.
- One idea per paragraph; short sentences; lists for steps and options; tables for comparisons.
- Headings are descriptive ("Rate limits", not "Notes"); keep heading levels in order.
- Every document says: what it is for, who it is for, when it was last updated, and who owns it.

## Language
- Match the project's language. For Thai documents keep technical terms in English where the team does (API, commit, endpoint); define a term on first use.
- Do not mix two languages inside one sentence unless it is a term. Numbers use digits; dates are `yyyy-mm-dd`.
- Active voice, present tense for how things work ("The service rejects files over 10 MB").

## Precision
- Commands are in code blocks and copy-paste ready, with the working directory stated.
- Paths, option names and environment variable names are exact. Examples are real and were run.
- Distinguish **must**, **should**, **may**. Give units and limits (ms, MB, count).
- Never include secrets. Use placeholders such as `<API_KEY>`.

## Specs
Requirements are testable ("returns 413 when the body exceeds 10 MB"), numbered, and each has an acceptance check. Non-goals are listed.

## ADRs (architecture decision records)
Short, immutable once accepted: context, decision, consequences, alternatives rejected, status (proposed, accepted, superseded by ...). A changed decision is a new ADR.

## READMEs
What it is, quick start (under 5 commands), usage examples, configuration, project layout, how to test, how to contribute, license.

## Runbooks
For an operator at 3 a.m.: symptom -> check -> fix -> verify -> escalate. Each step is a command or a click with the expected result.

## Reports
Summary on the first page with the conclusion and the numbers; method; findings with evidence; limitations; recommendations with owners. Prefer HTML (print to PDF) for sharing.
