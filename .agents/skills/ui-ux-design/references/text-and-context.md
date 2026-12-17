# Text, language and context

## Wording
- Short, specific, verbs on buttons ("Save changes", not "OK"). Same word for the same thing everywhere; use the words your users use.
- Put the important word first. Do not stack negatives. Numbers with units. Dates in the user's format.
- Messages and labels belong in one place so they can be translated and kept consistent.

## Thai (and other scripts with stacked marks)
- Thai needs more line height than Latin because of stacked vowels and tone marks: a body line height of about 1.5-1.7 is a sensible starting point; check that descenders and tone marks are not clipped in buttons, chips and single-line fields. (Convention from practice, verify visually with real text.)
- Use a font stack with a real Thai face (this project: Leelawadee UI, Noto Sans Thai) and test the mono stack with Thai too.
- Avoid letter-spacing, justified text, all-caps and faux italics on Thai; Thai has no word spaces, so allow wrapping at any point for long unbroken strings (`overflow-wrap: anywhere`) and never rely on spaces to size boxes.
- Mixed Thai and English in one line: keep sizes consistent; check baseline alignment of icons next to text.
- Do not truncate Thai in the middle of a syllable if you can avoid it; show the full text on demand.

## Small, always-on-top desktop apps (floating assistants, pets, widgets)
- **Do not steal focus.** Appearing, animating or updating must not take keyboard focus from the user's real work. Take focus only when the user clicked into the app.
- **Click-through where empty.** Transparent areas should pass clicks to the apps below; only real UI should capture the mouse.
- **Keep it small and quiet.** Few, brief notifications; a way to mute; no sound surprises.
- **Respect the screen.** Stay inside the visible work area on every monitor, survive monitor changes and different DPI scaling, and keep a way to reset the position.
- **Transparent windows have limits.** Content that moves outside the window is clipped; leave margin for shadows, wobble and overshoot, or keep the motion inside it.
- **Show state without words.** A glanceable status (idle, working, done, failed) beats text for something seen out of the corner of the eye, but never the only signal.
- **Hide cleanly.** Offer tray or hotkey to hide and show; background work continues and tells the user when it finishes.
- **Scrollbars and native controls** should match the theme (dark UI: `color-scheme: dark` and themed `scrollbar-color`), not the OS default light controls.

## Dark UI
- Layers by lightness (background < surface < raised), not by shadow alone; borders at low contrast but still visible (3:1 for borders that define a control).
- Avoid pure white text on pure black: very high contrast causes glare; use an off-white that still passes 4.5:1.
- Check every status colour on every surface it sits on.
