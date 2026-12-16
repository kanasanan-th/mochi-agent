# Performance tests

Purpose: catch regressions and accidental O(n^2), not to micro-benchmark. Tag tests `[perf]`.

## Pick the budget first
- Take it from the plan or requirement (e.g. "p95 under 200 ms for 10,000 items"). If none exists, measure the current behaviour on a realistic size and set the budget at about 2-3x that, so only real regressions fail.
- Budget at least one of: elapsed time, peak memory, output size, number of calls (database queries, file reads, process spawns).

## Cases
1. **Realistic large input**: size from real data (10x the typical case). Assert time < budget.
2. **Scaling**: run with N and 2N (or 10N); assert time grows near-linearly (ratio below ~3 for 2N), which catches quadratic code.
3. **Repeated calls**: 1,000 calls in a loop stay within budget and memory does not grow without bound (check heap before/after).
4. **Worst case**: pathological input (all duplicates, deeply nested, one huge line, regex backtracking input) is bounded or rejected.
5. **Call counts**: the number of queries/reads/spawns for a list of N items is constant or linear, not N per item per step.

## Practicalities
- Warm up once, then take the median of several runs; use a monotonic clock (`performance.now()`, `time.perf_counter()`).
- Keep CI-friendly: keep the large cases small enough to run in seconds, or put slow ones under a separate command and name it in the report.
- Do not assert tiny absolute numbers that depend on the machine; assert ratios or generous budgets.
- Node: `node --test` plus `performance.now()`; memory via `process.memoryUsage().heapUsed` after `global.gc()` if available.
- Python: `pytest` with `time.perf_counter()`; `tracemalloc` for memory. Go: `testing.B` benchmarks.
