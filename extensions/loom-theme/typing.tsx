// Works around a bug in the Mac app (WebKit). After a click on a chat in the sidebar, the message field has lost the focus but
// still gets what is typed. Its focus returns after the first letter, and the caret jumps before it: "there" becomes "heret".

import { useEffect } from "react";

const FIELD = '[data-composer] [role="textbox"]';

/** Focuses the message field just before text goes in. */
export function TypingFocus() {
  useEffect(() => {
    const focus = ({ target }: Event) => {
      const field = target instanceof Element ? target.closest<HTMLElement>(FIELD) : null;
      if (field !== null && field !== document.activeElement) field.focus({ preventScroll: true });
    };
    // Capture: runs before the editor's own listeners.
    document.addEventListener("beforeinput", focus, true);
    document.addEventListener("paste", focus, true);
    return () => {
      document.removeEventListener("beforeinput", focus, true);
      document.removeEventListener("paste", focus, true);
    };
  }, []);
  return null;
}
