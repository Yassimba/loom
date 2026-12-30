// What the apps' parts share on the page: the session areas (`areas`, told from inside each area), the
// launcher's token, the rows the launcher and the bar draw (from the registry Coding's "+" menu reads), and the pins,
// kept in this browser.

import { plugin, useMessageText, useNarrowViewport, useRegistry } from "@earendil-works/pi-roam/v1/web";
import { type SessionTabs, useSessionTabs } from "@earendil-works/pi-roam/v1/web/coding";
import { type SessionPart, SessionParts } from "@earendil-works/pi-roam/v1/web/transcript";
import { type ComponentType, useEffect, useMemo, useSyncExternalStore } from "react";
import { type BundleApp, partOfPane, pinsOf, rowsOf, withPin } from "./apps.ts";
import { Areas } from "./areas.ts";

/** The launcher, a view of a session's side area. */
export const AppsPane = plugin("yassimba.loom-theme").sidePart<undefined>("apps");

/** The page's session areas. */
export const areas = new Areas<SessionTabs>();

/**
 * Links the session area it is drawn in on a phone, where one view shows at a time: mounted by the composer of every
 * conversation (a part of its footer) and by the launcher. A desktop's area is linked by its pane layout (merge.tsx).
 * Draws nothing.
 */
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
 * Opens side entry `part` in area `tabs` in the launcher's place, if the launcher is open. On a desktop the view
 * first, placed where views last went (the launcher's own group), then the launcher out of its way. On a phone, where
 * one view shows at a time and closing the shown one shows the one before it, the launcher goes first.
 */
export function openApp(tabs: SessionTabs, part: string, narrow: boolean): void {
  const launcher = part === AppsPane.part ? undefined : tabs.views.find((view) => partOfPane(view.pane) === AppsPane.part);
  if (narrow && launcher !== undefined) tabs.close([launcher.pane]);
  tabs.open({ kind: "part", part });
  if (!narrow && launcher !== undefined) tabs.close([launcher.pane]);
}

/** The areas as the bar reads them. */
export function useAreas() {
  return useSyncExternalStore(areas.subscribe, areas.now, areas.now);
}

/** A row of the launcher: a side entry's part, its name and icon, and what it says of itself as an app. */
export type AppRow = {
  readonly part: string;
  readonly title: string;
  readonly icon: ComponentType;
  readonly app: BundleApp | undefined;
};

/** The launcher's rows: the bundle's apps, then Pi's views (apps.ts, `rowsOf`), named in the reader's words. */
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

/** Where the pins are kept: this browser's storage, for the person using it. */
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

/** Another tab of this browser pinned or unpinned: this one follows. */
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

/** The pinned parts, in the order they were pinned. */
export function usePins(): readonly string[] {
  return useSyncExternalStore(subscribePins, pinsNow, pinsNow);
}

/** Pins `part`, or unpins it. */
export function togglePin(part: string): void {
  const next = withPin(pinsNow(), part);
  setPins(next);
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // No storage (a private window that refuses it): the pins last as long as the page.
  }
}
