import { type ReactNode, useLayoutEffect, useState } from "react";
import { createPortal } from "react-dom";

/** Portals the permanent quota gauge beside Inbox, independently of the collapsible dock panel. */
export function FootGaugeSlot({ footer, children }: { readonly footer: HTMLElement; readonly children: ReactNode }) {
  const [slot, setSlot] = useState<HTMLSpanElement | null>(null);

  useLayoutEffect(() => {
    const target = footer.ownerDocument.createElement("span");
    target.setAttribute("data-subscriptions-foot-slot", "");
    let active = true;
    const sync = () => {
      if (!active) return;
      const anchor =
        footer.querySelector(":scope > [data-coding-inbox-entry]") ??
        footer.querySelector(":scope > [data-coding-things-switch]") ??
        footer.querySelector(":scope > [data-coding-pi-settings]");
      if (target.parentElement === footer && (anchor === null || target.nextElementSibling === anchor)) return;
      if (target.parentElement === footer && typeof footer.moveBefore === "function") {
        footer.moveBefore(target, anchor);
        return;
      }
      const focused = footer.ownerDocument.activeElement;
      footer.insertBefore(target, anchor);
      if (focused instanceof HTMLElement && target.contains(focused) && footer.ownerDocument.activeElement !== focused) {
        focused.focus({ preventScroll: true });
      }
    };
    sync();
    setSlot(target);
    const observer = new MutationObserver(sync);
    observer.observe(footer, { childList: true });
    return () => {
      active = false;
      observer.disconnect();
      target.remove();
    };
  }, [footer]);

  return slot?.parentElement === footer ? createPortal(children, slot) : null;
}
