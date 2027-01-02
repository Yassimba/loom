// Keeps what you read and where you type in place while panes come and go. Pi moves a pane to another parent for that, and
// then the browser forgets its scroll and its focus. Every such change also changes a size, so a ResizeObserver, which
// runs before the browser paints, is the one place to repair both.

const PANE = "[data-pane-element], [data-coding-strip-body]";

type Place = { readonly top: number; readonly atEnd: boolean; readonly text: Text | undefined; readonly offset: number; readonly screenTop: number };

export function keepPlace(): () => void {
  const places = new WeakMap<Element, Place>();
  const boxes = new WeakMap<Element, Box>();
  let focused: HTMLElement | undefined;
  /** In another box, a new scroll position is the browser's doing and not the reader's. */
  const check = (element: HTMLElement) => {
    const now = boxOf(element);
    const old = boxes.get(element) ?? now;
    boxes.set(element, now);
    const place = places.get(element);
    if (now.every((value, at) => value === old[at])) places.set(element, placeOf(element));
    else if (place && element.clientHeight > 0) putBack(element, place);
  };
  const resized = new ResizeObserver((entries) => {
    for (const { target } of entries) {
      if (!target.isConnected) resized.unobserve(target);
      else if (places.has(target)) check(target as HTMLElement);
    }
    if (document.activeElement === document.body && focused?.isConnected) focused.focus({ preventScroll: true });
  });
  const scrolled = ({ target }: Event) => {
    if (!(target instanceof HTMLElement) || !target.closest(PANE)) return;
    check(target);
    resized.observe(target);
  };
  const focus = ({ target }: Event) => {
    focused = target instanceof HTMLElement && target.closest("[data-pane-element]") ? target : undefined;
    if (focused) resized.observe(focused);
  };
  document.addEventListener("scroll", scrolled, { capture: true, passive: true });
  document.addEventListener("focusin", focus);
  return () => {
    resized.disconnect();
    document.removeEventListener("scroll", scrolled, { capture: true });
    document.removeEventListener("focusin", focus);
  };
}

type Box = readonly unknown[];
const boxOf = (element: Element): Box => [element.clientWidth, element.clientHeight, element.closest("[data-pane-body]")];

function placeOf(element: HTMLElement): Place {
  const { left, top, width } = element.getBoundingClientRect();
  const found = document.caretPositionFromPoint?.(left + width / 2, top + 1);
  const text = found?.offsetNode instanceof Text && element.contains(found.offsetNode) ? found.offsetNode : undefined;
  const offset = found?.offset ?? 0;
  return { top: element.scrollTop, atEnd: Math.abs(endOf(element) - element.scrollTop) < 4, text, offset, screenTop: text ? screenTopOf(text, offset) : 0 };
}

// A Range that lives on would lose its text when Pi moves the pane.
function screenTopOf(text: Text, offset: number) {
  const range = document.createRange();
  range.setStart(text, Math.min(offset, text.length));
  return range.getBoundingClientRect().top;
}

/** Safari before 27 counts a chat from its end. */
const endOf = (element: HTMLElement) => (element.dataset.reversed === undefined ? element.scrollHeight - element.clientHeight : 0);

function putBack(element: HTMLElement, { top, atEnd, text, offset, screenTop }: Place) {
  if (atEnd) element.scrollTop = endOf(element);
  else if (text?.isConnected) {
    const firstVisibleTop = element.getBoundingClientRect().top;
    element.scrollTop += screenTopOf(text, offset) - Math.max(screenTop, firstVisibleTop);
  } else element.scrollTop = top;
}
