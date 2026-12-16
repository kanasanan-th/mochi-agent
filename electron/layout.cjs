// Window placement maths, kept free of Electron so it can be tested.
//
// Normally the slime sits at the bottom of the window with the chat and speech
// bubble above it. When the slime is placed too close to the top of the screen
// there is no room above, so the layout flips: slime at the top of the window,
// chat and bubble below. The slime itself never moves on screen.
//
// When neither side has room for the full-size chat (a slime near the middle of
// the screen), the window gets shorter instead, and the chat shrinks with it.

const ZONE_GAP_BOTTOM = 2; // #app bottom padding (normal layout)
const ZONE_GAP_TOP = 2; // #app top padding (flipped layout)

// Screen y of the top of the slime for a window at `y`.
function slimeTopFor(y, flipped, height, zone) {
  return flipped ? y + ZONE_GAP_TOP : y + height - ZONE_GAP_BOTTOM - zone;
}

// Given the window's current position, height and orientation and the work
// area it is on, returns { x, y, height, flipped } that keep the slime where it
// is and the whole window on screen.
//
//   height     current window height
//   preferred  height the window should have when there is room
//   minHeight  never shorter than this (the chat needs some room)
//   lockFlip   keep the current orientation instead of choosing one
function resolveLayout({ x, y, flipped, height, preferred = height, minHeight = 0, width, zone, area, lockFlip = false }) {
  const slimeTop = slimeTopFor(y, flipped, height, zone);

  // Keep the slime itself, with the window's small padding around it, fully on
  // this display; it is never moved otherwise.
  const top = Math.min(
    Math.max(slimeTop, area.y + ZONE_GAP_TOP),
    area.y + area.height - zone - ZONE_GAP_BOTTOM
  );
  const roomAbove = top - area.y;
  const roomBelow = area.y + area.height - (top + zone);
  const wantAbove = preferred - ZONE_GAP_BOTTOM - zone;

  // Flip only when the chat does not fit above and there is more room below.
  // (lockFlip keeps the current side, so resizing the chat never makes it jump.)
  const nextFlipped = lockFlip ? flipped : roomAbove < wantAbove && roomBelow > roomAbove;

  let h;
  let ny;
  if (nextFlipped) {
    const room = Math.min(roomBelow, preferred - ZONE_GAP_TOP - zone);
    h = Math.max(minHeight, ZONE_GAP_TOP + zone + room);
    ny = top - ZONE_GAP_TOP;
  } else {
    const room = Math.min(roomAbove, wantAbove);
    h = Math.max(minHeight, room + zone + ZONE_GAP_BOTTOM);
    ny = top + zone + ZONE_GAP_BOTTOM - h;
  }
  const nx = Math.min(Math.max(x, area.x), area.x + area.width - width);
  return { x: Math.round(nx), y: Math.round(ny), height: Math.round(h), flipped: nextFlipped };
}

module.exports = { ZONE_GAP_BOTTOM, ZONE_GAP_TOP, slimeTopFor, resolveLayout };
