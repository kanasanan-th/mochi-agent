# Error and failure cases

Purpose: every failure is controlled, clearly reported, and leaves no damage. Tag tests `[error]`.

## Input errors
- Missing, null/undefined, wrong type, empty string, whitespace only, out of range, too long, wrong encoding, unknown enum value.
- Assert the error type and message (what was wrong, what was expected) and that nothing was written or sent.

## Dependency failures (use fakes)
- File missing, permission denied, disk full, locked, partially written.
- Network: timeout, connection refused, DNS failure, 4xx and 5xx, malformed body, slow body.
- Process/child: non-zero exit, killed by timeout, writes to stderr only, huge output.
- Database or store: unavailable, constraint violation, concurrent update.

## State and recovery
- After a failure in the middle of a multi-step operation, state is consistent (rolled back or clearly marked partial).
- Resources are released (handles, temp files, locks, timers); calling again after a failure works (idempotent retry).
- Retries are bounded; the last error is reported, not swallowed.

## Reporting
- Users see a helpful message with no stack trace, path secrets or internal ids; the log keeps the detail.
- Errors carry context when rethrown (which file, which id) and keep the original cause.

## Concurrency
- Two calls at once; a call during shutdown; cancellation mid-way; out-of-order responses.
