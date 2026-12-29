import { useEffect, useState } from "react";

/** A place of ours above a sidebar's foot, and whether that sidebar is folded. */
type RailSlot = { readonly slot: HTMLElement; readonly collapsed: boolean };

/**
 * A place above the foot of each sidebar on the page: the desktop's, a phone's drawer's. Pi Roam lets a plugin add to a
 * sidebar's top and its list (`CodingRailSections`), but above its foot only by replacing the whole foot.
 */
export function useRailSlots(): readonly RailSlot[] {
  const [slots, setSlots] = useState<readonly RailSlot[]>([]);
  useEffect(() => {
    const owned = new Map<Element, HTMLElement>();
    const sync = () => {
      const feet = [...document.querySelectorAll("[data-coding-rail-foot]")];
      const next = feet.map((foot) => {
        const slot = owned.get(foot) ?? document.createElement("div");
        owned.set(foot, slot);
        // Once: insisting on standing next to it would fight whoever else puts something there, without end.
        if (slot.parentElement !== foot.parentElement) foot.before(slot);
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
