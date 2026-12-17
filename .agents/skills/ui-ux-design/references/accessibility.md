# Accessibility checklist (WCAG 2.2, applied to apps)

Source: W3C, What's New in WCAG 2.2 <https://www.w3.org/WAI/standards-guidelines/wcag/new-in-22/>, and the WCAG 2.2 Understanding pages. The numbers below are the usual values; **check the exact normative text at W3C before quoting them to others** (secondary sources disagree on some criterion numbers, e.g. Focus Appearance is 2.4.13 at AAA, Focus Not Obscured (Minimum) is 2.4.11 at AA).

## Perceivable
- **Text contrast (1.4.3, AA):** at least 4.5:1 for normal text, 3:1 for large text (about 24px, or 19px bold). Check every text token against every background it appears on, including hover, disabled-but-readable and text on translucent layers. `design-check` computes this for design tokens.
- **Non-text contrast (1.4.11, AA):** 3:1 for the parts of controls and graphics needed to understand them (borders of inputs, icons that carry meaning, focus rings, chart lines).
- **Not colour alone (1.4.1, A):** status also has a word, icon or shape (a red dot also says "failed").
- **Resize and reflow (1.4.4, 1.4.10):** text can grow to 200% and content reflows without loss; avoid fixed heights that clip text. Thai needs more vertical room than Latin.
- **Text spacing (1.4.12, AA):** no loss when line height, paragraph and letter spacing are increased.

## Operable
- **Keyboard (2.1.1, A):** everything works from the keyboard; no keyboard traps (2.1.2); Escape or a visible control leaves every popup.
- **Visible focus (2.4.7, AA):** a focus indicator is always visible; use `:focus-visible`. Microsoft's Windows guidance says the same: focus must be visible and obvious, initial focus goes on the primary (safe) action, tab order follows visual order (<https://learn.microsoft.com/en-us/windows/uwp/accessibility/keyboard-accessibility>).
- **Focus not obscured (2.4.11, AA, new in 2.2):** a focused control is not completely hidden by a sticky bar, popup or overlay.
- **Target size, minimum (2.5.8, AA, new in 2.2):** pointer targets are at least 24 by 24 CSS pixels, or have enough space around them. Make small icon buttons 24px or larger; 32px or more is more comfortable.
- **Pointer gestures and dragging (2.5.1, 2.5.7):** anything done by dragging also has a click or key alternative.
- **Timing (2.2.x):** no hidden time limits on reading or deciding; moving or auto-updating content can be paused.
- **Seizures (2.3.1):** nothing flashes more than three times a second.

## Understandable
- **Consistent navigation and identification (3.2.3, 3.2.4):** the same control has the same label everywhere.
- **Error identification and suggestion (3.3.1, 3.3.3):** say which field, what is wrong and how to fix it. Prevent errors for legal, financial or data-changing actions (3.3.4).
- **Labels (3.3.2) and status messages (4.1.3):** every input has a visible label; results of actions are announced to assistive technology (`role="status"` / `aria-live`).

## Robust
- Use native elements (button, input, label, details) before ARIA; if you use ARIA, follow the pattern (role, name, state, keyboard).
- Names: every icon-only button has an accessible name (`aria-label` or text).

## Motion
- Respect `prefers-reduced-motion`. See [motion.md](motion.md).

## Quick test (5 minutes)
1. Unplug the mouse: reach and use the main task with Tab, Shift+Tab, Enter, Space, Escape, arrows.
2. Zoom to 200% and shrink the window: nothing clipped or overlapping.
3. Squint or grey-scale the screen: is status still readable?
4. Turn on reduced motion in the OS: does the UI still make sense?
5. Run the project's automated checks, then the ones a script cannot do (screen reader read-out of one screen).
