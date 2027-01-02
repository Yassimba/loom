const REST = 150;

export function hideBarsWhileReading(): () => void {
  let readerScroll: "touched" | { readonly scroller: HTMLElement; readonly from: number } | undefined;
  let fingers = 0;
  let timer = 0;
  const mark = (on: boolean) => document.documentElement.toggleAttribute("data-reading", on);
  const whenHidden = new ResizeObserver(([entry]) => entry?.target.clientHeight === 0 && mark(false));
  const rest = () => {
    if (fingers > 0 || typeof readerScroll !== "object") return;
    const { scroller, from } = readerScroll;
    readerScroll = undefined;
    const { scrollTop, clientHeight, scrollHeight } = scroller;
    // Safari before 27 counts a chat from its end.
    const toEnd = scroller.dataset.reversed === undefined ? scrollHeight - clientHeight - scrollTop : -scrollTop;
    whenHidden.disconnect();
    whenHidden.observe(scroller);
    mark(scrollTop > from && toEnd > clientHeight / 2);
  };
  const later = () => {
    clearTimeout(timer);
    timer = window.setTimeout(rest, REST);
  };
  const scrolled = ({ target }: Event) => {
    if (!readerScroll || !(target instanceof HTMLElement) || !target.closest("[data-coding-strip-body]")) return;
    if (readerScroll === "touched") readerScroll = { scroller: target, from: target.scrollTop };
    later();
  };
  const touch = ({ type, touches }: TouchEvent) => {
    fingers = touches.length;
    if (type === "touchstart") readerScroll = "touched";
    else later();
  };
  const events = ["touchstart", "touchend", "touchcancel"] as const;
  document.addEventListener("scroll", scrolled, { capture: true, passive: true });
  for (const type of events) document.addEventListener(type, touch, { passive: true });
  return () => {
    clearTimeout(timer);
    whenHidden.disconnect();
    mark(false);
    document.removeEventListener("scroll", scrolled, { capture: true });
    for (const type of events) document.removeEventListener(type, touch);
  };
}
