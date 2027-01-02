import { useCommandTakes } from "@earendil-works/pi-roam/v1/web";
import { isModifierKey } from "@earendil-works/pi-roam/v1/web/kit";
import { useEffect } from "react";

function blockKey(event: KeyboardEvent) {
  event.preventDefault();
  event.stopImmediatePropagation();
  // Pi stops waiting for the second key when the focus moves.
  window.dispatchEvent(new FocusEvent("focusout"));
}

function focusMessageField(pane: Element) {
  const field = pane.querySelector<HTMLElement>("[data-composer-field] [contenteditable]");
  // Pi checks right after that its pane has the focus, or it takes it back.
  queueMicrotask(() => document.activeElement === pane && field?.focus({ preventScroll: true }));
}

export function PaneKeys() {
  const takes = useCommandTakes();
  useEffect(() => {
    let ranPaneKey = false;
    const pressed = (event: KeyboardEvent) => {
      if (isModifierKey(event.key)) return;
      const waiting = document.querySelector("[data-key-pending]") !== null;
      ranPaneKey = waiting && takes(event);
      if (waiting && !ranPaneKey) blockKey(event);
    };
    // Pi's keys focus a chat's pane, where typing does nothing. Go on to its message field.
    const focused = ({ target }: FocusEvent) => {
      if (ranPaneKey && target instanceof Element && target.matches("[data-pane-body]")) focusMessageField(target);
    };
    const clicked = () => {
      ranPaneKey = false;
    };
    window.addEventListener("keydown", pressed, true);
    window.addEventListener("pointerdown", clicked, true);
    document.addEventListener("focusin", focused);
    return () => {
      window.removeEventListener("keydown", pressed, true);
      window.removeEventListener("pointerdown", clicked, true);
      document.removeEventListener("focusin", focused);
    };
  }, [takes]);
  return null;
}
