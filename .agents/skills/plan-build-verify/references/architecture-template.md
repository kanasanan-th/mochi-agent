# Architecture plan: what each part must contain

Keep the whole plan to 1-3 pages. Prefer lists and one small diagram over prose.

1. **Goal and non-goals** - one paragraph. Non-goals prevent scope creep; list at least two.
2. **Requirements and constraints** - functional needs, quality needs (performance target, security level, compatibility), fixed constraints (language, framework, deadline, licence).
3. **Context** - what exists today that this touches (modules, data, external services). Cite file paths.
4. **Folder structure** - a tree of new or changed folders and files, each with a one-line purpose. Mark new vs changed.
5. **Modules and boundaries** - for each module: responsibility (one sentence), depends on, depended on by. No cycles. Say where side effects (disk, network, process, UI) live.
6. **Interfaces** - for each public function, route, event or message: inputs with types and limits, outputs, errors it can raise, who calls it. This is the contract the tests will check.
7. **Data and flow** - how data moves for the main case and for one failure case. A small text or mermaid diagram is enough.
8. **Decisions** - each as: decision, why, alternatives rejected. Use the ADR shape (context, decision, consequences) for anything hard to reverse.
9. **Risks and mitigations** - technical, security, performance, migration. Mark each risk high/medium/low.
10. **Test strategy** - which cases per module (normal, boundary, invalid, error, performance, security) and which tools. Name the budgets (e.g. p95 under 200 ms).
11. **Steps** - ordered list of small steps, each independently verifiable and revertible, each with its check.
12. **Open questions** - things the person must decide. Never answer these yourself.

Smells to avoid: a plan with no non-goals, no interfaces, no failure case, or steps like "implement the feature".
