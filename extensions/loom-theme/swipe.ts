// The swipe itself: one finger pushing a chat's row to the right, or two on a trackpad pushing it either way. A finger
// to the left stays Pi's: that closes the phone's drawer. The row follows by a CSS variable, so a drag renders nothing.

/** Movement (px) before a touch is a swipe or the page's own scroll, for good. */
const DECIDE = 8;
/** A touch this close (px) to the screen's edge is the phone's own Back. */
const EDGE = 24;
/** The part of its width a row is pushed to archive on release. */
const FAR = 0.4;
/** A flick archives sooner: from this speed (px/ms) and distance (px). */
const FLICK = 0.5;
const FLICK_MIN = 48;
/** The speed is measured over the last ms before the release. */
const RECENT = 100;
/** A trackpad says nothing when the fingers lift: the swipe ends after this pause (ms). */
const PAUSE = 120;
/** How long (ms) a row slides on or back; `layout.css` has the same. */
const SLIDE = 200;

export function archives(pushed: number, width: number, speed: number): boolean {
  return pushed >= width * FAR || (pushed >= FLICK_MIN && speed >= FLICK);
}

function push(line: HTMLElement, by: number, state: "drag" | "armed" | "slide"): void {
  line.style.setProperty("--frame-swipe", `${by}px`);
  line.dataset["frameSwipe"] = state;
  // Sliding back to 0 keeps its side.
  if (by !== 0) line.toggleAttribute("data-frame-swipe-left", by < 0);
}

/** Slides `line` back to its place; `then` once it is there. */
export function slideBack(line: HTMLElement, then: () => void): void {
  push(line, 0, "slide");
  setTimeout(() => {
    delete line.dataset["frameSwipe"];
    line.style.removeProperty("--frame-swipe");
    then();
  }, SLIDE);
}

type Swipes = {
  /** The row to push for a swipe that starts on `target`, if any. */
  readonly lineAt: (target: EventTarget | null) => HTMLElement | undefined;
  readonly onStart: (line: HTMLElement) => void;
  /** Released: far enough to archive, or not. */
  readonly onEnd: (line: HTMLElement, archive: boolean) => void;
};

/** Follows the swipes on the rows in `rail` until the function it returns is called. */
export function trackSwipes(rail: HTMLElement, { lineAt, onStart, onEnd }: Swipes): () => void {
  /** `way`: 1 to the right, -1 to the left; `pushed` is how far that way. */
  let drag: { readonly line: HTMLElement; readonly way: 1 | -1; readonly width: number; pushed: number } | undefined;
  const start = (line: HTMLElement, way: 1 | -1) => {
    drag = { line, way, width: line.offsetWidth, pushed: 0 };
    onStart(line);
  };
  const move = (to: number) => {
    if (drag === undefined) return;
    drag.pushed = Math.min(drag.width, Math.max(0, to));
    push(drag.line, drag.way * drag.pushed, archives(drag.pushed, drag.width, 0) ? "armed" : "drag");
  };
  /** Without a `speed` the swipe was taken away: never an archive. */
  const release = (speed?: number) => {
    if (drag === undefined) return;
    const { line, way, width, pushed } = drag;
    drag = undefined;
    const archive = speed !== undefined && archives(pushed, width, speed);
    if (archive) push(line, way * width, "slide");
    onEnd(line, archive);
  };

  let touch: { readonly id: number; x: number; readonly y: number; readonly line: HTMLElement; samples: { x: number; at: number }[] } | undefined;
  const mine = (event: TouchEvent) => [...event.changedTouches].find(({ identifier }) => identifier === touch?.id);
  const touchStart = (event: TouchEvent) => {
    // Also a finger whose end never came.
    touch = undefined;
    release();
    const [finger] = event.touches;
    if (event.touches.length !== 1 || finger === undefined || finger.clientX < EDGE) return;
    const line = lineAt(event.target);
    if (line !== undefined) touch = { id: finger.identifier, x: finger.clientX, y: finger.clientY, line, samples: [] };
  };
  const touchMove = (event: TouchEvent) => {
    const finger = mine(event);
    if (touch === undefined || finger === undefined) return;
    if (drag === undefined) {
      const [right, down] = [finger.clientX - touch.x, Math.abs(finger.clientY - touch.y)];
      if (Math.hypot(right, down) < DECIDE) return;
      if (right < down * 1.5 || !event.cancelable) {
        touch = undefined;
        return;
      }
      start(touch.line, 1);
      // From here, so that the row doesn't jump.
      touch.x = finger.clientX;
    }
    // Neither the page's scroll nor the drawer's own swipe.
    if (event.cancelable) event.preventDefault();
    event.stopPropagation();
    touch.samples = [...touch.samples.filter(({ at }) => event.timeStamp - at <= RECENT), { x: finger.clientX, at: event.timeStamp }];
    move(finger.clientX - touch.x);
  };
  const touchEnd = (event: TouchEvent) => {
    if (touch === undefined || mine(event) === undefined) return;
    const recent = touch.samples.filter(({ at }) => event.timeStamp - at <= RECENT);
    touch = undefined;
    const [first, last] = [recent[0], recent.at(-1)];
    const speed = first !== undefined && last !== undefined && last.at > first.at ? (last.x - first.x) / (last.at - first.at) : 0;
    release(event.type === "touchcancel" ? undefined : speed);
  };

  let paused: ReturnType<typeof setTimeout> | undefined;
  let scrolling = false;
  const wheel = (event: WheelEvent) => {
    // The first event of a scroll decides what it is: the browser only lets that one be taken.
    if (!scrolling && drag === undefined && touch === undefined) {
      const sideways = Math.abs(event.deltaX) > 2 * Math.abs(event.deltaY);
      const trackpad = event.deltaMode === WheelEvent.DOM_DELTA_PIXEL && !event.shiftKey && !event.ctrlKey;
      const line = sideways && trackpad && event.cancelable ? lineAt(event.target) : undefined;
      if (line !== undefined) start(line, event.deltaX < 0 ? 1 : -1);
    }
    scrolling = true;
    clearTimeout(paused);
    paused = setTimeout(() => {
      scrolling = false;
      if (touch === undefined) release(0);
    }, PAUSE);
    if (drag === undefined || touch !== undefined) return;
    // Not the browser's Back or Forward.
    event.preventDefault();
    move(drag.pushed - drag.way * event.deltaX);
  };

  const stop = new AbortController();
  const { signal } = stop;
  // On the window, before the drawer's own listener on the document.
  window.addEventListener("touchstart", touchStart, { capture: true, passive: true, signal });
  window.addEventListener("touchmove", touchMove, { capture: true, passive: false, signal });
  window.addEventListener("touchend", touchEnd, { capture: true, passive: true, signal });
  window.addEventListener("touchcancel", touchEnd, { capture: true, passive: true, signal });
  rail.addEventListener("wheel", wheel, { passive: false, signal });
  return () => {
    clearTimeout(paused);
    stop.abort();
    release();
  };
}
