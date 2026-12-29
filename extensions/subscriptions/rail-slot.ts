import "./rail-slot.css";
import { useEffect, useState } from "react";

// CodingRailSections only offers header and body positions. Keep the footer DOM dependency here.
const FOOTER = "[data-coding-rail-foot]";
const DOCK = "[data-rcarmo-rail-dock]";
const SLOT = "[data-rcarmo-rail-slot]";

type OwnedSlot = { readonly id: number; readonly slot: HTMLElement; readonly dock: HTMLElement };

type RailSlot = Pick<OwnedSlot, "id" | "slot"> & {
  readonly footer: HTMLElement;
  readonly collapsed: boolean;
};

function placeDock(parent: HTMLElement, dock: HTMLElement, footer: HTMLElement) {
  if (dock.nextElementSibling === footer) return;
  if (dock.parentElement === parent && typeof parent.moveBefore === "function") {
    parent.moveBefore(dock, footer);
    return;
  }
  const focused = footer.ownerDocument.activeElement;
  parent.insertBefore(dock, footer);
  if (focused instanceof HTMLElement && dock.contains(focused) && footer.ownerDocument.activeElement !== focused) {
    focused.focus({ preventScroll: true });
  }
}

function release({ slot, dock }: OwnedSlot) {
  slot.remove();
  if (!dock.hasChildNodes()) dock.remove();
}

/** Mount a named portal target before the footer of each Coding rail. */
export function useRailSlots(name: string, order: number): readonly RailSlot[] {
  const [mounts, setMounts] = useState<readonly RailSlot[]>([]);

  useEffect(() => {
    const owned = new Map<HTMLElement, OwnedSlot>();
    let nextId = 0;
    let previous: readonly RailSlot[] | undefined;
    let active = true;

    const sync = () => {
      if (!active) return;
      const seen = new Set<HTMLElement>();
      const next: RailSlot[] = [];
      for (const footer of document.querySelectorAll<HTMLElement>(FOOTER)) {
        // The desktop footer wrapper and the drawer's command scope each host one footer.
        const parent = footer.parentElement;
        if (!parent || seen.has(parent)) continue;
        seen.add(parent);

        let dock = parent.querySelector<HTMLElement>(`:scope > ${DOCK}`);
        let entry = owned.get(parent);
        if (entry && (entry.dock !== dock || entry.slot.parentElement !== dock)) {
          release(entry);
          owned.delete(parent);
          entry = undefined;
          if (dock?.parentElement !== parent) dock = null;
        }
        if (!dock) {
          dock = footer.ownerDocument.createElement("div");
          dock.setAttribute("data-rcarmo-rail-dock", "");
        }
        placeDock(parent, dock, footer);

        if (!entry) {
          const slots = [...dock.querySelectorAll<HTMLElement>(`:scope > ${SLOT}`)];
          // DOM markers rendezvous across bundles. Never borrow or remove another controller's slot.
          if (slots.some((slot) => slot.dataset.rcarmoRailSlot === name)) continue;
          const slot = footer.ownerDocument.createElement("div");
          slot.dataset.rcarmoRailSlot = name;
          slot.style.order = String(order);
          dock.insertBefore(slot, slots.find((other) => Number(other.style.order) > order) ?? null);
          entry = { id: ++nextId, slot, dock };
          owned.set(parent, entry);
        }
        next.push({
          id: entry.id,
          slot: entry.slot,
          footer,
          collapsed: footer.closest("[data-coding-sidebar]")?.hasAttribute("data-collapsed") ?? false,
        });
      }

      for (const [parent, entry] of owned) {
        if (seen.has(parent)) continue;
        release(entry);
        owned.delete(parent);
      }
      if (
        previous?.length === next.length &&
        previous.every((p, i) => p.slot === next[i]?.slot && p.footer === next[i]?.footer && p.collapsed === next[i]?.collapsed)
      )
        return;
      previous = next;
      setMounts(next);
    };

    const observer = new MutationObserver(sync);
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["data-collapsed", "data-coding-rail-foot", "data-coding-sidebar"],
    });
    sync();

    return () => {
      active = false;
      observer.disconnect();
      for (const entry of owned.values()) release(entry);
    };
  }, [name, order]);

  return mounts;
}
