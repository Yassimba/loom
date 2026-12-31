import { useEffect, useState } from "react";
import styles from "./styles.module.css";

type RailSlot = { readonly slot: HTMLElement; readonly collapsed: boolean };

/**
 * Adds an element to the bottom row of each sidebar (desktop, and the drawer on a phone). It changes the page directly,
 * because Pi Roam only lets a plugin replace that whole row, not add to it.
 */
export function useRailSlots(): readonly RailSlot[] {
  const [slots, setSlots] = useState<readonly RailSlot[]>([]);
  useEffect(() => {
    const owned = new Map<Element, HTMLElement>();
    const sync = () => {
      const feet = [...document.querySelectorAll("[data-coding-rail-foot]")];
      const next = feet.map((foot) => {
        const slot = owned.get(foot) ?? document.createElement("div");
        slot.className = styles.slot ?? "";
        slot.dataset.limits = "";
        owned.set(foot, slot);
        if (slot.parentElement !== foot) foot.append(slot);
        return { slot, collapsed: foot.closest("[data-coding-sidebar]")?.hasAttribute("data-collapsed") ?? false };
      });
      for (const [foot, slot] of owned) {
        if (feet.includes(foot)) continue;
        slot.remove();
        owned.delete(foot);
      }
      setSlots((now) =>
        now.length === next.length && now.every(({ slot, collapsed }, at) => slot === next[at]?.slot && collapsed === next[at]?.collapsed) ? now : next,
      );
    };
    const observer = new MutationObserver(sync);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-collapsed"] });
    sync();
    return () => {
      observer.disconnect();
      for (const slot of owned.values()) slot.remove();
    };
  }, []);
  return slots;
}
