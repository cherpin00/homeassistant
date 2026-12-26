// Brightness maths for the light tiles. Levels are whole percents, 0 = off.

// True for a light whose brightness can be set (not on/off only, not unavailable).
export function dimmable(stateObj) {
  const modes = stateObj?.attributes?.supported_color_modes ?? [];
  return stateObj?.state !== "unavailable" && modes.some((m) => m !== "onoff" && m !== "unknown");
}

// Level after dragging `dx` px from `start` on a tile `width` px wide. Relative to
// where the light was, so touching a tile never makes it jump. Stops at 1%:
// switching off is a tap, so sliding to the bottom cannot do it by accident.
export function dragLevel(start, dx, width) {
  return Math.min(100, Math.max(1, Math.round(start + (dx / width) * 100)));
}
