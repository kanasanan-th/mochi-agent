---
name: design-check
description: Check that the implemented UI follows the project's design - reads the CSS design tokens and DESIGN.md, then reports colours that bypass tokens, tokens missing from or extra in DESIGN.md, text and UI colour contrast (WCAG), small click targets, missing focus-visible styles, missing prefers-reduced-motion handling, missing dark color-scheme and unthemed scrollbars. Use when the user asks to verify the UI against the design, to audit styles, to find hard-coded colours, to check contrast or accessibility in CSS, or after changing styles or design tokens. Thai triggers - "ตรวจ UI ตรงกับ design ไหม", "เช็คสี", "ตรวจ token", "เช็ค contrast", "UI ไม่ตรง design". Not for judging visual taste, and not a substitute for looking at the running UI.
license: MIT (see LICENSE.txt)
compatibility: Needs Node.js 18+ to run scripts/design_check.mjs. Static analysis of CSS files only; it does not run the app or take screenshots.
metadata:
  version: "1.0"
  category: design
---

# Design check

A script reads the CSS and the design document and lists where they disagree, so a person only has to judge the findings. It cannot see layout, spacing rhythm or whether something looks right: always look at the running UI as well (see the `ui-ux-design` skill).

## Workflow

1. **Run it** from the project root:
   `node .agents/skills/design-check/scripts/design_check.mjs` (defaults: CSS `src/renderer/styles.css`, design doc `DESIGN.md`). Run with `--help` for options (`--css`, `--design`, `--format json`, `--fail-on error|warn|none`).
2. **Read the report by severity.**
   - **error**: objectively wrong (a token used in the design doc that does not exist, text token below 3:1, no dark `color-scheme` in a dark theme).
   - **warn**: probably wrong (a hard-coded colour equal to a token, text below 4.5:1, a focus style missing, small click target, animation without a reduced-motion path).
   - **info**: worth a look (hard-coded colours that match no token, tokens not in the design doc).
3. **Decide per finding**: fix it, or accept it with a reason (write the reason in `DESIGN.md` or the pull request). Do not silence the script by loosening it.
4. **Fix with tokens**: replace the value with `var(--token)`; if the value is new and meant to be reused, add a token to `:root` **and** to the token table in `DESIGN.md`.
5. **Re-run** until the remaining findings are ones you have accepted. Then look at the screen: the script passing does not mean the design is right.

## What it checks

| Check | Why |
| --- | --- |
| Hard-coded colour equals a token value | The token should be used, so a theme change reaches it |
| Hard-coded colour matches no token | Possible drift; either a missing token or a one-off |
| Tokens in `:root` vs the token table in `DESIGN.md` | The document is the contract: tokens missing from it, or documented but absent from the CSS |
| Contrast of text tokens on surface tokens | WCAG 1.4.3: 4.5:1 normal text; reported as the lowest ratio over the surfaces |
| Contrast of the border token on surfaces | WCAG 1.4.11 is 3:1 for the edges that define a control; low-contrast decorative lines are only noted |
| `:focus-visible` rules | A visible keyboard focus (WCAG 2.4.7) |
| `prefers-reduced-motion` | Animations and transitions need a reduced-motion path |
| `color-scheme` and global `scrollbar-color` | Native controls and scrollbars should match a dark theme |
| Buttons/chips smaller than 24px | WCAG 2.5.8 target size (literal `px` sizes only) |

Details and limits are in [references/checks.md](references/checks.md).

## Rules

- Report, do not rewrite: the script never edits files.
- Contrast ratios use the WCAG relative-luminance formula; translucent colours are blended over the surface they sit on.
- A finding is a prompt for judgement. Say what you decided for each, and which ones you could not verify.
