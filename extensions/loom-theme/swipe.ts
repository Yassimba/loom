// Follows the swipe: one finger to the right, or two on a trackpad either way. A finger only uncovers the Archive button, because
// the same swipe opens the phone's sidebar. One finger to the left stays Pi's, which closes that sidebar. The row moves by a CSS
// variable, so React doesn't render during a drag.

/** After this movement (px), a touch is either a swipe or a scroll, for good. */
const DECIDE = 8;
/** Leave touches this close (px) to the screen's edge to the phone's Back gesture. */
const EDGE = 24;
/** Archive when the row is pushed this part of its width. */
const FAR = 0.4;
/** Archive sooner on a flick: this speed (px/ms) over this distance (px). */
const FLICK = 0.5;
const FLICK_MIN = 48;
/** Measure the speed over the last ms before the release. */
const RECENT = 100;
/** A trackpad doesn't report lifted fingers, so a pause (ms) ends the swipe. */
const PAUSE = 120;
/** How far (px) a finger pushes a row: the Archive button and the gap beside it. Keep the same as in `layout.css`. */
const BUTTON = 104;
/** How long (ms) a row slides. Keep the same as in `layout.css`. */
const SLIDE = 200;

export function archives(pushed: number, width: number, speed: number): boolean {
  return pushed >= width * FAR || (pushed >= FLICK_MIN && speed >= FLICK);
}

/** Whether a row that a finger let go of stays open, with its Archive button. */
export function staysOpen(pushed: number, speed: number): boolean {
  return Math.abs(speed) >= FLICK ? speed > 0 : pushed >= BUTTON / 2;
}

function push(line: HTMLElement, by: number, state: "drag" | "armed" | "slide" | "open"): void {
  line.style.setProperty("--frame-swipe", `${by}px`);
  line.dataset["frameSwipe"] = state;
  // At 0, keep the last side while the row slides back.
  if (by !== 0) line.toggleAttribute("data-frame-swipe-left", by < 0);
}

/** Slides `line` back, then calls `then`. */
export function slideBack(line: HTMLElement, then: () => void): void {
  push(line, 0, "slide");
  setTimeout(() => {
    delete line.dataset["frameSwipe"];
    line.style.removeProperty("--frame-swipe");
    then();
  }, SLIDE);
}

/** Slides `line` out of the list. */
export function slideAway(line: HTMLElement, way: 1 | -1 = 1): void {
  push(line, way * line.offsetWidth, "slide");
}

/** What a swipe does to its row: put it back, leave it open with its Archive button, or archive it. */
export type Outcome = "back" | "open" | "archive";

type Swipes = {
  /** The row to push for a swipe on `target`, if any. */
  readonly lineAt: (target: EventTarget | null) => HTMLElement | undefined;
  readonly onStart: (line: HTMLElement) => void;
  readonly onEnd: (line: HTMLElement, outcome: Outcome) => void;
};

/** Call the result to stop. */
export function trackSwipes(rail: HTMLElement, { lineAt, onStart, onEnd }: Swipes): () => void {
  /** `way`: 1 for right, -1 for left. `pushed`: how far (px) that way. `finger`: not a trackpad. */
  let drag: { readonly line: HTMLElement; readonly way: 1 | -1; readonly width: number; readonly finger: boolean; pushed: number } | undefined;
  const start = (line: HTMLElement, way: 1 | -1, finger: boolean) => {
    drag = { line, way, width: finger ? BUTTON : line.offsetWidth, finger, pushed: 0 };
    onStart(line);
  };
  const move = (to: number) => {
    if (drag === undefined) return;
    drag.pushed = Math.min(drag.width, Math.max(0, to));
    const armed = drag.finger ? staysOpen(drag.pushed, 0) : archives(drag.pushed, drag.width, 0);
    push(drag.line, drag.way * drag.pushed, armed ? "armed" : "drag");
  };
  /** No `speed` means the swipe was cancelled, so the row goes back. */
  const release = (speed?: number) => {
    if (drag === undefined) return;
    const { line, way, width, finger, pushed } = drag;
    drag = undefined;
    if (speed === undefined) return onEnd(line, "back");
    if (finger) {
      const open = staysOpen(pushed, speed);
      if (open) push(line, BUTTON, "open");
      return onEnd(line, open ? "open" : "back");
    }
    const archive = archives(pushed, width, speed);
    if (archive) slideAway(line, way);
    onEnd(line, archive ? "archive" : "back");
  };

  let touch: { readonly id: number; x: number; readonly y: number; readonly line: HTMLElement; samples: { x: number; at: number }[] } | undefined;
  const mine = (event: TouchEvent) => [...event.changedTouches].find(({ identifier }) => identifier === touch?.id);
  const touchStart = (event: TouchEvent) => {
    // Also clears a touch whose end was never reported.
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
      // An open row also closes by a swipe to the left.
      const open = touch.line.dataset["frameSwipe"] === "open";
      if ((open ? Math.abs(right) : right) < down * 1.5 || !event.cancelable) {
        touch = undefined;
        return;
      }
      start(touch.line, 1, true);
      // Count from here, so the row doesn't jump.
      touch.x = finger.clientX - (open ? BUTTON : 0);
    }
    // Stops the page's scroll and the sidebar's own swipe.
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
    // Decide on a scroll's first event, because browsers only let that one be cancelled.
    if (!scrolling && drag === undefined && touch === undefined) {
      const sideways = Math.abs(event.deltaX) > 2 * Math.abs(event.deltaY);
      const trackpad = event.deltaMode === WheelEvent.DOM_DELTA_PIXEL && !event.shiftKey && !event.ctrlKey;
      const line = sideways && trackpad && event.cancelable ? lineAt(event.target) : undefined;
      if (line !== undefined) start(line, event.deltaX < 0 ? 1 : -1, false);
    }
    scrolling = true;
    clearTimeout(paused);
    paused = setTimeout(() => {
      scrolling = false;
      if (touch === undefined) release(0);
    }, PAUSE);
    if (drag === undefined || touch !== undefined) return;
    // Stops the browser's Back and Forward gestures.
    event.preventDefault();
    move(drag.pushed - drag.way * event.deltaX);
  };

  const stop = new AbortController();
  const { signal } = stop;
  // On the window, to run before the listener of Pi's sidebar on the document.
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
