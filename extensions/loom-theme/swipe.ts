// Follows the swipe: one finger to the right, or two on a trackpad either way. A finger only uncovers the Archive button, because
// the same swipe opens the phone's sidebar. One finger to the left stays Pi's, which closes that sidebar. The row moves by a CSS
// variable, so React doesn't render during a drag.

import { DragGesture, WheelGesture } from "@use-gesture/vanilla";

/** After this movement (px), a touch is either a swipe or a scroll, for good. */
const DECIDE = 8;
/** Leave touches this close (px) to the screen's edge to the phone's Back gesture. */
const EDGE = 24;
/** Archive when the row is pushed this part of its width. */
const FAR = 0.4;
/** A finger this fast (px/ms) opens or closes a row, however far it pushed. */
const FLICK = 0.5;
/** How far (px) a finger pushes a row: the Archive button and the gap beside it. Keep the same as in `layout.css`. */
const BUTTON = 104;
/** How long (ms) a row slides. Keep the same as in `layout.css`. */
const SLIDE = 200;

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

/** A row under a finger. `from`: where (px) its push starts. */
type Finger = { readonly line: HTMLElement; readonly from: number };

type Swipes = {
  /** The row to push for a swipe on `target`, if any. */
  readonly lineAt: (target: EventTarget | null) => HTMLElement | undefined;
  readonly onStart: (line: HTMLElement) => void;
  readonly onEnd: (line: HTMLElement, outcome: Outcome) => void;
};

/** Call the result to stop. */
export function trackSwipes(rail: HTMLElement, { lineAt, onStart, onEnd }: Swipes): () => void {
  // Without touch, the library would follow the mouse instead.
  const finger =
    "ontouchstart" in window
      ? new DragGesture(
          // On the window, to run before the listener of Pi's sidebar on the document.
          window,
          ({ first, last, cancel, event, initial, xy, velocity: [speed], direction: [way], touches, memo }): Finger | undefined => {
            const [right, down] = [xy[0] - initial[0], Math.abs(xy[1] - initial[1])];
            let swipe: Finger | undefined = memo;
            if (first) {
              const line = initial[0] < EDGE ? undefined : lineAt(event.target);
              // An open row also closes by a swipe to the left.
              const open = line?.dataset["frameSwipe"] === "open";
              if (line === undefined || touches > 1 || !event.cancelable || (open ? Math.abs(right) : right) < down * 1.5) {
                cancel();
                return undefined;
              }
              // Count from here, so the row doesn't jump.
              swipe = { line, from: right - (open ? BUTTON : 0) };
              onStart(line);
            }
            if (swipe === undefined) return undefined;
            const { line, from } = swipe;
            const pushed = Math.min(BUTTON, Math.max(0, right - from));
            if (last) {
              const open = event.type !== "touchcancel" && staysOpen(pushed, speed * way);
              if (open) push(line, BUTTON, "open");
              onEnd(line, open ? "open" : "back");
              return undefined;
            }
            // Stops the page's scroll and the sidebar's own swipe.
            if (event.cancelable) event.preventDefault();
            event.stopPropagation();
            push(line, pushed, staysOpen(pushed, 0) ? "armed" : "drag");
            if (touches > 1) cancel();
            return swipe;
          },
          { axis: "x", axisThreshold: { touch: DECIDE }, eventOptions: { capture: true, passive: false }, pointer: { touch: true } },
        )
      : undefined;
  const trackpad = new WheelGesture(
    rail,
    ({ first, last, event, movement: [right], memo }): HTMLElement | undefined => {
      let line: HTMLElement | undefined = memo;
      // Decide on a scroll's first event, because browsers only let that one be cancelled.
      if (first) {
        const sideways = Math.abs(event.deltaX) > 2 * Math.abs(event.deltaY);
        const mouse = event.deltaMode !== WheelEvent.DOM_DELTA_PIXEL || event.shiftKey || event.ctrlKey;
        line = sideways && !mouse && event.cancelable ? lineAt(event.target) : undefined;
        if (line !== undefined) onStart(line);
      }
      if (line === undefined) return undefined;
      const far = Math.abs(right) >= line.offsetWidth * FAR;
      // The library ends a scroll after a pause, because a trackpad doesn't report lifted fingers.
      if (last) {
        if (far) slideAway(line, right < 0 ? 1 : -1);
        onEnd(line, far ? "archive" : "back");
        return undefined;
      }
      // Stops the browser's Back and Forward gestures.
      event.preventDefault();
      push(line, -right, far ? "armed" : "drag");
      return line;
    },
    {
      // The row only moves the way that the scroll began.
      bounds: (state) => {
        const deltaX = state?.event.deltaX ?? 0;
        return { left: deltaX < 0 ? -rail.offsetWidth : 0, right: deltaX < 0 ? 0 : rail.offsetWidth };
      },
      eventOptions: { passive: false },
      from: [0, 0],
    },
  );
  return () => {
    finger?.destroy();
    trackpad.destroy();
  };
}
