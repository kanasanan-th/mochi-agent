---
name: ui-ux-design
description: Design and review user interfaces and user experience - check a screen, flow or component against usability heuristics, accessibility (WCAG 2.2), every UI state (loading, empty, error, success, partial), feedback and error messages, motion and reduced motion, keyboard and focus, Thai and multilingual text, and the conventions of small always-on-top desktop apps. Produces a prioritised findings list and concrete fixes. Use when asked to design, mock up, critique, review, polish or audit a UI, a screen, a component, a flow or an animation, to improve UX, or to check accessibility. Thai triggers - "ออกแบบ UI", "รีวิว UI", "ปรับ UX", "ตรวจ design", "เช็ค accessibility", "หน้าจอดูแปลก", "ทำให้ใช้ง่ายขึ้น". Not for visual brand identity or illustration, and not for backend work.
license: MIT (see LICENSE.txt)
compatibility: Works with any agent that can read files. The design-check skill (its design_check script, Node.js 18+) automates the checks that can be done on CSS.
metadata:
  version: "1.0"
  category: design
---

# UI / UX design and review

Good UI work starts from who uses the screen and what they are trying to do, not from colours. Use this skill to design a screen before it is built, or to review one that exists, and to leave a short list of findings that someone can act on.

## Workflow

1. **Frame it (2 minutes).** Write three lines: who uses this, what they want to finish, and where they use it (device, window size, how often, how much attention they can give). Read the project's own design document first (`DESIGN.md` here) and use its tokens and rules; do not invent a second system.
2. **Walk the flow, not just the screen.** List the steps from "I want to..." to "done", including the first-use case and the failure case. Mark every place the user waits, decides, or could lose work.
3. **Check the ten heuristics** ([references/heuristics.md](references/heuristics.md)). For each one note "ok", or a finding. Heuristics are rules of thumb, not law: say why a finding matters in this context.
4. **Check every state** ([references/states-and-feedback.md](references/states-and-feedback.md)): loading, empty, error, success, partial, offline/disabled, long text, many items, none. Most defects hide in the states nobody mocked up.
5. **Check accessibility** ([references/accessibility.md](references/accessibility.md)): contrast, keyboard path and visible focus, target size, text scaling, not relying on colour alone, reduced motion. Run the script of the `design-check` skill for the parts a script can see.
6. **Check motion** ([references/motion.md](references/motion.md)): does each animation explain something (cause, place, status)? Is there a reduced-motion path? Does it ever block the user?
7. **Check text and context** ([references/text-and-context.md](references/text-and-context.md)): wording (short, specific, in the user's language), Thai line height and fonts, and the rules for small always-on-top desktop apps (click-through, focus stealing, multi-monitor, DPI).
8. **Write the findings** with [references/review-template.md](references/review-template.md): severity, where, what the user experiences, the fix. Fix the High ones; list the rest.
9. **Verify in the real thing.** Look at the running UI at the sizes and states that matter (use the browser or the app). A screenshot of the final state beats a claim. If you cannot run it, say so.

## Rules of thumb

- Show what the system is doing: every action gets feedback within about a second; long work shows progress or a state the user can leave.
- Let people undo, cancel and leave. Prefer undo over "are you sure?" for reversible actions; confirm only what cannot be undone, and say what will be lost.
- Recognise, do not recall: show the options, defaults and recent choices instead of asking the user to remember or type.
- One primary action per view; destructive actions are visually different and never the default focus.
- Errors say what happened, why if known, and what to do next, in plain words, near the thing that failed. No raw stack traces, codes alone, or blame.
- Consistency beats novelty: same thing, same look, same place, same word. Reuse the project's tokens and components.
- Do not rely on colour alone, on hover alone, or on motion alone to carry meaning.
- Keyboard first: everything reachable and operable without a mouse, focus always visible, focus order follows reading order, Escape closes what Enter or click opened.
- Design for the worst content: very long names, many items, no items, slow network, a language with taller glyphs.
- Prefer removing a control or sentence to styling it.

## Output

A findings list (severity High / Medium / Low), the fix for each, what you verified and how, and what you could not verify. If you changed files, say which and why. Keep it short; do not restate the whole checklist.

## Sources

The references summarise and link to primary sources (Nielsen Norman Group, W3C WCAG 2.2, Microsoft keyboard accessibility guidance, web.dev and Primer on motion, the W3C Design Tokens Community Group). Numbers that came from secondary sources are marked "check the source"; verify them before quoting them to others.
