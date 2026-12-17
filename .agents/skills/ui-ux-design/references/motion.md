# Motion

Sources: web.dev "Animation and motion" <https://web.dev/learn/accessibility/motion>, Primer "Motion and animation" <https://primer.style/accessibility/design-guidance/motion-and-animation>, Smashing Magazine "Creating accessible UI animations" <https://smashingmagazine.com/2023/11/creating-accessible-ui-animations>. Durations vary by source: use them as starting values and test on the real interface.

## Purpose first
Animate to explain: where something came from or went (open from the slime, close into it), what changed, that work is happening. If removing the animation changes nothing for understanding, it is decoration: keep it small, short and optional.

## Timing (starting values)
- Instant feedback (hover, press): about 100-150 ms.
- State change (toggle, expand): about 200-300 ms.
- Layout change or entrance: about 300-500 ms; a complex sequence rarely needs more than about 800 ms.
- Leaving is usually quicker than arriving (about 75% of the enter time).
- Use ease-out for things entering, ease-in for things leaving; avoid the plain `ease` default for important motion; springs suit "physical" objects.
- Never make the user wait for an animation to finish before they can act.

## Reduced motion
- Honour the OS setting: CSS `@media (prefers-reduced-motion: reduce)` and, for animations driven by script, `matchMedia('(prefers-reduced-motion: reduce)')`.
- "Reduced" is not always "none": remove travel, bounce, parallax and large scaling; keep a short fade or colour change so state changes stay understandable. Essential motion (a progress indicator) may stay, slower or simpler.
- A common blunt fallback is to set durations to near zero for everything.

## Physical / wobbly motion (springs)
- Drive it from a damped spring so it settles; cap the overshoot; keep the rest state exactly neutral (clear the transform at the end).
- Respect the room the element has: a transform that leaves the window or container is clipped, which looks like a bug.
- Do not fight another animation on the same property; let one win while it runs.
- Do not let motion carry the only signal.

## Checks
- Does each animation have a reason? Can the user interrupt it? Does it end in the exact resting state?
- Does it hold up when triggered rapidly (toggling five times)?
- Is the frame rate fine on a modest machine, and does it pause when the window is hidden?
