// Where the app's one tooltip goes (TooltipLayer.tsx); kept apart so it can be tested without a window.
const GAP = 8;     // px between the element and its label
const EDGE = 6;    // px kept free at the window's edges

/** Where a label goes: centred above the element, or below when it would leave the window at the top. */
export function placeTip(el: { left: number; top: number; bottom: number; width: number }, tip: { width: number; height: number },
  win: { width: number; height: number }, preferBelow = false) {
  const roomAbove = el.top - GAP - tip.height >= EDGE;
  const roomBelow = el.bottom + GAP + tip.height <= win.height - EDGE;
  const below = preferBelow ? roomBelow || !roomAbove : !roomAbove && roomBelow;
  const top = below ? el.bottom + GAP : el.top - GAP - tip.height;
  const left = Math.min(Math.max(EDGE, el.left + el.width / 2 - tip.width / 2), Math.max(EDGE, win.width - EDGE - tip.width));
  return { left: Math.round(left), top: Math.round(Math.max(EDGE, top)), below };
}

