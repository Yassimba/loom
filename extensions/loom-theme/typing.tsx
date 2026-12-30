// Keeps a message's first letter first. In the Mac app (WebKit) a press on a chat in the sidebar takes the focus out of
// the message field but leaves the caret in it, so a letter typed next still goes there: WebKit writes it and only then
// gives the field its focus back. Pi's editor takes that for a return to the field and puts the caret where it last knew
// it, before the letter, and the rest is written in front of it ("there" became "heret"). A field focused before the
// text goes in has no focus to get back halfway.

import { useEffect } from "react";

/** Pi's message field, a chat's or a new one's. */
const FIELD = '[data-composer] [role="textbox"]';

/** Focuses a message field text is about to go into, while it is mounted. Draws nothing. */
export function TypingFocus() {
  useEffect(() => {
    const focus = ({ target }: Event) => {
      const field = target instanceof Element ? target.closest<HTMLElement>(FIELD) : null;
      if (field !== null && field !== document.activeElement) field.focus({ preventScroll: true });
    };
    // Captured: before the editor's own handling of them.
    document.addEventListener("beforeinput", focus, true);
    document.addEventListener("paste", focus, true);
    return () => {
      document.removeEventListener("beforeinput", focus, true);
      document.removeEventListener("paste", focus, true);
    };
  }, []);
  return null;
}
