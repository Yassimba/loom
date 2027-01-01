export type Box = { readonly left: number; readonly top: number; readonly width: number; readonly height: number };
type Size = Pick<Box, "width" | "height">;
type Spot = { readonly left: number; readonly top: number };

const EDGE = 8;
const GAP = 8;
/** From the panel's edge to its words. */
const INSET = 13;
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

/** On the top edge, so that it hides little of the thing. It stays in view when the top is scrolled away. */
export function placeInCorner(near: Box, size: Size, scroller: Box): Spot {
  const lowest = Math.max(scroller.top + EDGE, near.top + near.height - size.height);
  const top = Math.min(Math.max(near.top - size.height / 2, scroller.top + EDGE), lowest);
  return { left: Math.max(scroller.left + EDGE, near.left + near.width - size.width - EDGE), top };
}

export function placePanel(near: Box, size: Size, view: Box, narrow: boolean): Spot {
  const lowest = view.top + view.height - size.height - EDGE;
  if (narrow) return { left: view.left + EDGE, top: Math.max(view.top + EDGE, lowest) };
  const below = near.top + near.height + GAP;
  const above = near.top - size.height - GAP;
  const top = below <= lowest ? below : above >= view.top + EDGE ? above : Math.max(view.top + EDGE, lowest);
  // Its words line up with the words it is about.
  return { left: within(near.left - INSET, view.left + EDGE, view.left + view.width - size.width - EDGE), top };
}

/** The view as wide as the chat, so that the panel doesn't cover the sidebar. All of it when the chat is too narrow. */
export function besideChat(view: Box, chat: Box | undefined, size: Size): Box {
  if (chat === undefined || chat.width < size.width + 2 * EDGE) return view;
  return { ...view, left: chat.left, width: chat.width };
}

export function visibleView(): Box {
  const view = window.visualViewport;
  return view
    ? { left: view.offsetLeft, top: view.offsetTop, width: view.width, height: view.height }
    : { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight };
}
