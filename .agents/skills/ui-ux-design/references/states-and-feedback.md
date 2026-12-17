# UI states and feedback

Every screen that shows data or runs work has more states than the one in the mock-up. Design and review all of them. Sources are practitioner guides (for example <https://uxdesign.cc/designing-for-different-ui-states-87d60130f85f>); treat specific timings as conventions, not rules.

## The state list (copy into a review)

| State | What the user needs | Typical mistakes |
| --- | --- | --- |
| **Loading** | Something is happening, roughly how long, that they can leave or cancel | Blank screen; spinner forever; layout jumps when content arrives |
| **Empty (first use)** | Why it is empty and the one thing to do next | A blank box; "No data"; a lecture |
| **Empty (after filtering/search)** | That the filter caused it, and how to clear it | Same message as first use |
| **Error** | What failed, why if known, what to do, retry, where | Raw error text; only a code; error far from the cause; blaming the user |
| **Success** | That it worked, what changed, how to undo | Silent success; a toast that vanishes before it can be read |
| **Partial** | Which parts loaded or failed, each with its own retry | One failure blanks the whole screen |
| **Disabled / unavailable** | Why it is unavailable and how to enable it | Greyed out with no reason |
| **Long / many / odd content** | Truncation with full text available, wrapping, scrolling that keeps context | Overflow, clipped text, a 400-character name pushing buttons away |
| **Offline / slow / interrupted** | What was saved, what will happen when back | Lost input |
| **First run / permission needed** | One clear step at a time | A wall of setup |

## Loading
- Known layout: a skeleton with the same shape avoids layout shift; unknown shape or a button action: a small spinner. A short delay (about 300 ms) before showing either avoids flicker on fast responses (convention).
- Long work (seconds or more): show what is happening and allow cancel; let the user continue elsewhere. Say when it ends.

## Feedback
- Acknowledge every action near where it happened. Use the weakest feedback that works: state change on the control > inline message > toast > modal.
- Toasts: readable for several seconds, pausable, never the only place an error appears, keep a way to see it again.
- Destructive or irreversible actions: say what will be lost; prefer undo. Do not use optimistic UI for payments, deletions or anything where a false "success" is costly.

## Errors, writing them
1. What happened, in the user's words. 2. Why, if known and useful. 3. What to do next (a button when possible). 4. Keep technical detail behind "Details", never the only content.
Bad: `Error 0x80070057`. Better: `Could not save notes.txt because the folder is read-only. Choose another folder.`

## Forms and inputs
- Label every input; put hints before the error, not instead of it; validate when the user leaves the field or submits, not on every key.
- Radio = choose exactly one (same `name`); checkbox = choose any; do not mix the two meanings. Disable a submit button only if you say why.
- Keep what the user typed when something fails.
