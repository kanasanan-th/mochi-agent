# Checks in detail

`scripts/design_check.mjs` parses CSS with a small tolerant parser (comments, nested at-rules, `:root` blocks). It is deliberately simple; it is not a full CSS engine.

## Tokens
- A token is a custom property declared in a `:root` rule: `--name: value`.
- Colour tokens are those whose value is a hex, `rgb()/rgba()` or `hsl()` colour.
- `DESIGN.md` is expected to list tokens in backticks (`--accent`). A token list row may name several tokens (`--bg`, `--surface`). Names are compared exactly.
- Tokens whose names are layout or typography (`--radius`, `--font*`, `--scroll-thumb`) are not required to be documented as colours but are still listed if missing from the document (info).

## Hard-coded colours
- Colours written outside `:root` as hex, `rgb()`, `rgba()` or `hsl()`.
- A colour equal to a token value (after normalising `#abc` to `#aabbcc` and ignoring case) is a **warn**: use the token.
- Others are **info**, counted per distinct value with a few example lines.
- Colours inside `url(...)`, gradients stops are checked too; shadows with black or white at low alpha are ignored (they are not theme colours).
- The inline SVG or JS-built colours are out of scope (the script reads CSS files only).

## Contrast
- Text tokens: `--text`, `--text-2`, `--muted`, `--faint`, `--accent` (and any token matching `^--text`), against the surface tokens: `--bg`, `--surface`, `--surface-2`, `--surface-3`, `--raised`, `--code-bg`.
- Result per text token: the lowest ratio across surfaces. Below 4.5:1 is a **warn**; below 3:1 is an **error**. `--faint` is often used for hints and placeholders: if it is only decorative, accept the warning in writing.
- Border token (`--line`): translucent colours are blended over each surface first. Below 3:1 is reported as **info** (it is fine for decorative dividers, not for the only edge of an input).

## States and motion
- Focus: at least one `:focus-visible` rule must exist, and no rule may remove the outline (`outline: none`/`0`) without a `:focus-visible` replacement for the same selector family (heuristic: warn when `outline: none` appears and no `:focus-visible` exists at all).
- Motion: if any `animation`, `@keyframes` or `transition` exists, a `@media (prefers-reduced-motion: reduce)` block must exist (**warn** otherwise).

## Native controls
- `color-scheme: dark` (or `dark light`) in `:root` when the background token is dark (**error** if missing: native controls will be light).
- A global `scrollbar-color` (on `*`, `html` or `:root`) so scrollbars match the theme (**warn** if missing).

## Targets
- Rules whose selector looks like a button or chip (`button`, `.btn`, `.icon-btn`, `.chip`, `.pill`, `[role=button]`) with a literal `px` `width`/`height`/`min-*` below 24 are a **warn**. Sizes set in other units, by content or by padding are not seen.

## Not covered (look at the running UI)
Spacing, alignment and visual hierarchy, responsive behaviour, content overflow, motion quality, real keyboard order, screen-reader output, text rendering of the real fonts (Thai), and everything built from JavaScript.
