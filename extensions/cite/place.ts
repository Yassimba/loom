export type Box = { readonly left: number; readonly top: number; readonly width: number; readonly height: number };
type Size = Pick<Box, "width" | "height">;
type Spot = { readonly left: number; readonly top: number };

const EDGE = 8;
const GAP = 8;
const SELECTION_HANDLES = 28;

const within = (value: number, min: number, max: number) => Math.max(min, Math.min(value, max));
const beside = (near: Box, size: Size, view: Box) =>
  within(near.left + near.width / 2 - size.width / 2, view.left + EDGE, view.left + view.width - size.width - EDGE);

/** Below the selection for touch, because phones show their Copy menu above. */
export function placeButton(near: Box, size: Size, view: Box, touch: boolean): Spot {
  const above = near.top - size.height - GAP;
  const below = near.top + near.height + (touch ? SELECTION_HANDLES : GAP);
  const lowest = view.top + view.height - size.height - EDGE;
  const fits = (top: number) => top >= view.top + EDGE && top <= lowest;
  const [first, second] = touch ? [below, above - SELECTION_HANDLES] : [above, below];
  const top = fits(first) ? first : fits(second) ? second : within(first, view.top + EDGE, lowest);
  return { left: beside(near, size, view), top };
}

export function placePanel(near: Box, size: Size, view: Box, narrow: boolean): Spot {
  const lowest = view.top + view.height - size.height - EDGE;
  if (narrow) return { left: view.left + EDGE, top: Math.max(view.top + EDGE, lowest) };
  const below = near.top + near.height + GAP;
  const above = near.top - size.height - GAP;
  const top = below <= lowest ? below : above >= view.top + EDGE ? above : Math.max(view.top + EDGE, lowest);
  return { left: beside(near, size, view), top };
}

export function visibleView(): Box {
  const view = window.visualViewport;
  return view
    ? { left: view.offsetLeft, top: view.offsetTop, width: view.width, height: view.height }
    : { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight };
}
