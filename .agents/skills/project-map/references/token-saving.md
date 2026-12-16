# Saving tokens when working in a codebase

Read this before opening more than two files.

## Order of operations

1. **Map** (`PROJECT_MAP.md`): stack, commands, layout. Already read.
2. **Locate by name**: list or glob file names in the folder the map points to. File and folder names usually answer "where".
3. **Locate by symbol**: search for the function, class, route, config key or error string (`grep`/`rg`). A search result is cheaper than a file.
4. **Read ranges, not files**: open the matching lines plus ~30 lines of context. Open a whole file only when you must change most of it.
5. **Read the nearest test** to learn intended behaviour before reading a long implementation.
6. **Skim, do not dump**: for logs and command output keep only failures and the last 30-40 lines.

## Habits that waste the most

| Habit | Instead |
| --- | --- |
| Reading every file in a folder | Search for the symbol, read the 2 hits |
| Re-reading a file you already read | Keep a 3-line note of what matters |
| Pasting a whole file into the reply | Quote the changed lines only |
| Running the full test suite after each edit | Run the one test file, run all once at the end |
| Printing huge command output | Redirect to a file, then `tail` or search it |
| Exploring generated or vendored folders | They are excluded from the map for a reason |

## When history gets long

Summarise decisions in a short list (what was decided, what is left, which files changed) and continue from that summary instead of the full transcript.

## Stable prefix

Put the stable parts (project map, conventions, the task brief) first and the changing parts (new errors, new files) last. Stable prefixes can be cached by many agents and APIs.
