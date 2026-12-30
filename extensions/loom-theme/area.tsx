// State that the launcher and the title bar share.

import { plugin, useMessageText, useNarrowViewport, useRegistry } from "@earendil-works/pi-roam/v1/web";
import { type SessionTabs, useSessionTabs } from "@earendil-works/pi-roam/v1/web/coding";
import { type SessionPart, SessionParts } from "@earendil-works/pi-roam/v1/web/transcript";
import { type ComponentType, useEffect, useMemo, useSyncExternalStore } from "react";
import { type BundleApp, partOfPane, pinsOf, rowsOf, withPin } from "./apps.ts";
import { Areas } from "./areas.ts";

export const AppsPane = plugin("yassimba.loom-theme").sidePart<undefined>("apps");

export const areas = new Areas<SessionTabs>();

/** Tells `areas` about the session area it is in. For phones only: on a desktop, `merge.tsx` does this. */
export function PhoneLink() {
  const tabs = useSessionTabs();
  const narrow = useNarrowViewport();
  useEffect(() => {
    if (!narrow || tabs === undefined) return;
    return areas.link(tabs.area, tabs, { visible: [tabs.shown], beside: [], hidden: false, grid: undefined });
  }, [tabs, narrow]);
  return null;
}

/**
 * Opens `part` and closes the launcher. The order matters. A desktop puts the new view where the launcher is, so the launcher
 * closes last. On a phone, closing the shown view shows the one before it, so the launcher closes first.
 */
export function openApp(tabs: SessionTabs, part: string, narrow: boolean): void {
  const launcher = part === AppsPane.part ? undefined : tabs.views.find((view) => partOfPane(view.pane) === AppsPane.part);
  if (narrow && launcher !== undefined) tabs.close([launcher.pane]);
  tabs.open({ kind: "part", part });
  if (!narrow && launcher !== undefined) tabs.close([launcher.pane]);
}

export function useAreas() {
  return useSyncExternalStore(areas.subscribe, areas.now, areas.now);
}

export type AppRow = {
  readonly part: string;
  readonly title: string;
  readonly icon: ComponentType;
  readonly app: BundleApp | undefined;
};

export function useRows(): { readonly apps: readonly AppRow[]; readonly views: readonly AppRow[] } {
  const parts = useRegistry(SessionParts);
  const text = useMessageText();
  return useMemo(() => {
    const rows = rowsOf<SessionPart>(parts ?? [], AppsPane.part);
    const drawn = (list: typeof rows.apps) =>
      list.flatMap(({ entry, app }): AppRow[] => (entry.slot === "side" ? [{ part: entry.part, title: text(entry.title), icon: entry.icon, app }] : []));
    return { apps: drawn(rows.apps), views: drawn(rows.views) };
  }, [parts, text]);
}

/** The key in this browser's storage. */
const KEY = "yassimba.loom-theme.pins";

function kept(): readonly string[] {
  try {
    return pinsOf(localStorage.getItem(KEY));
  } catch {
    return [];
  }
}

let pins: readonly string[] | undefined;
const pinListeners = new Set<() => void>();

const pinsNow = (): readonly string[] => {
  pins ??= kept();
  return pins;
};

function setPins(next: readonly string[]): void {
  pins = next;
  for (const changed of [...pinListeners]) changed();
}

/** Follows changes made in another browser tab. */
function onStorage(event: StorageEvent): void {
  if (event.key === KEY) setPins(kept());
}

function subscribePins(changed: () => void): () => void {
  if (pinListeners.size === 0) window.addEventListener("storage", onStorage);
  pinListeners.add(changed);
  return () => {
    pinListeners.delete(changed);
    if (pinListeners.size === 0) window.removeEventListener("storage", onStorage);
  };
}

export function usePins(): readonly string[] {
  return useSyncExternalStore(subscribePins, pinsNow, pinsNow);
}

export function togglePin(part: string): void {
  const next = withPin(pinsNow(), part);
  setPins(next);
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // Private windows may refuse storage. The pins then last until the page closes.
  }
}
