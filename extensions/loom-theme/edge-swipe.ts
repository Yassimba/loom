// Opens the phone's sidebar with a swipe from the screen's edge. Pi ignores swipes that start within 48px of it, but thumbs
// start there. Such a swipe also reaches Pi as a second touch, moved past those 48px, so its sidebar still follows the finger.

/** Pi ignores touches that start this close (px) to the edge. */
const IGNORED = 48;
/** Browsers start their Back gesture this close (px) to the edge. */
const BACK = 20;
/** Safari on an iPhone leaves its Back gesture to a page that cancels the touch. The other browsers don't. */
const canKeep = "standalone" in navigator;
/** These keep their taps, which a cancelled touch loses. */
const TAPPED = "a, button, input, textarea, select, [role=button], [contenteditable]";
/** The second touch needs an id that no finger has. */
const ID = 7_000;

/** Whether a touch this far (px) from the edge needs help: Pi ignores it, and the browser won't go back with it. */
export const needsHelp = (fromEdge: number, canGoBack: boolean): boolean => fromEdge < IGNORED && fromEdge >= (canGoBack ? BACK : 0);

/** Call the result to stop. */
export function trackEdge(): () => void {
  let swipe: { readonly finger: Touch; readonly shift: number; sent: boolean } | undefined;
  /** Sends the second touch, at `finger`. Whether Pi took it. */
  const send = (type: string, finger: Touch, cancelable: boolean): boolean => {
    if (swipe === undefined) return false;
    const { target } = swipe.finger;
    const touch = { identifier: ID, target, clientX: finger.clientX + swipe.shift, clientY: finger.clientY };
    const down = type === "touchstart" || type === "touchmove" ? [touch] : [];
    // A plain event, because Safari can't construct a `Touch`. It doesn't bubble, so only listeners that catch it on the way
    // down hear it, like Pi's.
    return !target.dispatchEvent(Object.assign(new Event(type, { cancelable }), { changedTouches: [touch], touches: down, targetTouches: down }));
  };
  const start = (event: TouchEvent) => {
    if (!event.isTrusted) return;
    if (swipe?.sent) send("touchcancel", swipe.finger, false);
    swipe = undefined;
    const [finger] = event.touches;
    const main = document.querySelector("main[data-narrow]");
    if (event.touches.length !== 1 || finger === undefined || main === null || !(event.target instanceof Node) || !main.contains(event.target)) return;
    const rtl = getComputedStyle(main).direction === "rtl";
    const fromEdge = rtl ? window.innerWidth - finger.clientX : finger.clientX;
    // Only at the very edge, because a cancelled touch doesn't scroll either.
    const canGoBack = window.navigation.canGoBack && !(fromEdge < BACK && keep(event));
    if (!needsHelp(fromEdge, canGoBack)) return;
    swipe = { finger, shift: rtl ? -IGNORED : IGNORED, sent: false };
  };
  /** Whether the touch is ours now, and the browser won't go back with it. */
  const keep = (event: TouchEvent): boolean => {
    if (!canKeep || !event.cancelable || (event.target instanceof Element && event.target.closest(TAPPED) !== null)) return false;
    event.preventDefault();
    return true;
  };
  const follow = (event: TouchEvent) => {
    if (!event.isTrusted || swipe === undefined) return;
    const { identifier } = swipe.finger;
    const finger = [...event.changedTouches].find((touch) => touch.identifier === identifier);
    if (finger === undefined) return;
    // Not before the finger moves: Pi would take the two touches for two fingers.
    if (!swipe.sent && event.type === "touchmove") {
      swipe.sent = true;
      send("touchstart", swipe.finger, true);
    }
    if (swipe.sent && send(event.type, finger, event.cancelable) && event.cancelable) event.preventDefault();
    if (event.type !== "touchmove") swipe = undefined;
  };
  const stop = new AbortController();
  const { signal } = stop;
  window.addEventListener("touchstart", start, { capture: true, passive: !canKeep, signal });
  window.addEventListener("touchmove", follow, { capture: true, passive: false, signal });
  window.addEventListener("touchend", follow, { capture: true, passive: true, signal });
  window.addEventListener("touchcancel", follow, { capture: true, passive: true, signal });
  return () => stop.abort();
}
