// Rules for merging two side-by-side areas of a session into one with tabs, and for splitting them again. They only build
// Pi's own edits (`PaneEdit`); `merge.tsx` applies them.

import type { PaneEdit, PaneGroup, PaneId, PaneNode, PaneSplit } from "@earendil-works/pi-roam/v1/web/layout";

export const CHAT = "transcript" as PaneId;

/** Shows the chat's group alone and hides the others: Pi's "Zoom pane". */
export const ALONE: readonly PaneEdit[] = [{ kind: "zoom", pane: CHAT }];

/** A side dragged narrower than this (px) merges. */
export const LEAST = 200;

/** The side left (`first`) or right (`second`) of a line. */
export type Side = "first" | "second";

export type LineEdit = Extract<PaneEdit, { readonly kind: "resize" }>;

/**
 * The side that a drag makes too narrow, if any. `moved` is in px, above 0 to the right. The limit is `LEAST`, or a third of both
 * sides where that is less. Otherwise a line between two narrow sides could not stand anywhere.
 */
export function squeezed(first: number, second: number, moved: number): Side | undefined {
  const least = Math.min(LEAST, (first + second) / 3);
  if (moved < 0 && first + moved < least) return "first";
  if (moved > 0 && second - moved < least) return "second";
  return undefined;
}

function groupsOf(tree: PaneNode): readonly PaneGroup[] {
  return tree.kind === "group" ? [tree] : tree.children.flatMap(groupsOf);
}

/**
 * Describes `tree` (`Stands` in `areas.ts` explains the fields). Only counts the panes in `drawn`, because Pi keeps a pane in
 * the tree while its plugin is off.
 */
export function standsOf(tree: PaneNode, drawn: readonly PaneId[]) {
  const groups = groupsOf(tree).flatMap((group) => {
    const tabs = group.tabs.filter((pane) => drawn.includes(pane));
    const shows = tabs.find((pane) => pane === group.active) ?? tabs[0];
    return shows === undefined ? [] : [{ tabs, shows, zoomed: group.zoomed === true }];
  });
  const zoomed = groups.find((group) => group.zoomed);
  return {
    visible: (zoomed === undefined ? groups : [zoomed]).map((group) => group.shows),
    beside: groups.flatMap((group) => (group.tabs.includes(CHAT) ? [] : group.tabs)),
    hidden: zoomed?.tabs.includes(CHAT) === true,
  };
}

/** The lowest row with the line's two groups in different children, and the index of those children. */
function rowOf(tree: PaneNode, edit: LineEdit): { readonly row: PaneSplit; readonly at: { readonly [side in Side]: number } } | undefined {
  if (tree.kind === "group" || edit.direction !== "row") return undefined;
  const holding = (group: LineEdit["first"]) => tree.children.findIndex((child) => groupsOf(child).some((each) => each.paneGroup === group));
  const at = { first: holding(edit.first), second: holding(edit.second) };
  if (at.first === -1 || at.second === -1) return undefined;
  if (at.first === at.second) return rowOf(tree.children[at.first]!, edit);
  return tree.direction === "row" ? { row: tree, at } : undefined;
}

/**
 * Turns the views on `side` of the line into tabs of the other side. `shows` is the pane to show after, `went` lists the moved
 * panes. The chat becomes the first tab. If the other side has several groups, the chat's group takes the tabs, else its first.
 * Returns `undefined` if the line is not between two sides of a row.
 */
export function mergeOf(
  tree: PaneNode,
  edit: LineEdit,
  side: Side,
): { readonly edits: readonly PaneEdit[]; readonly shows: PaneId; readonly went: readonly PaneId[] } | undefined {
  const line = rowOf(tree, edit);
  if (line === undefined) return undefined;
  const { row, at } = line;
  const goes = groupsOf(row.children[at[side]]!).flatMap((group) => group.tabs);
  const went = goes.includes(CHAT) ? [CHAT, ...goes.filter((pane) => pane !== CHAT)] : goes;
  const stays = groupsOf(row.children[at[side === "first" ? "second" : "first"]]!);
  const chats = stays.find((group) => group.tabs.includes(CHAT));
  const into = chats ?? stays[0]!;
  const first = went[0] === CHAT || (side === "first" && chats === undefined);
  const before = first ? (into.tabs[0] ?? null) : null;
  const shows = into.active ?? into.tabs[0]!;
  const edits: PaneEdit[] = went.map((pane) => ({ kind: "move", pane, paneGroup: into.paneGroup, before }));
  // Pi shows each moved tab, so go back to the one that showed.
  edits.push({ kind: "activate", pane: shows });
  // Pi gives the freed width to the side before it. If that is a third side, restore its width.
  const third = side === "first" ? row.children[at.first - 1] : undefined;
  if (third !== undefined) {
    const own = row.sizes[at.first - 1]!;
    edits.push({
      kind: "resize",
      direction: "row",
      first: groupsOf(third)[0]!.paneGroup,
      second: stays[0]!.paneGroup,
      share: own / (own + row.sizes[at.first]! + row.sizes[at.second]!),
    });
  }
  return { edits, shows, went };
}

/**
 * Puts newly opened views where they belong. If everything was one group of tabs, they join it, and the shown tab stays unless a
 * new one has the focus. If the chat was alone in its group, they go beside it: after a merge, Pi would add them to the chat's tabs.
 */
export function openedOf(before: PaneNode, now: PaneNode, focused: PaneId | undefined): readonly PaneEdit[] {
  const had = groupsOf(before);
  const own = had.find((group) => group.tabs.includes(CHAT));
  const chats = groupsOf(now).find((group) => group.paneGroup === own?.paneGroup && group.tabs.includes(CHAT));
  if (own === undefined || chats === undefined) return [];
  const { paneGroup } = chats;
  const known = new Set(had.flatMap((group) => group.tabs));
  const opened = groupsOf(now).flatMap((group) => group.tabs.filter((pane) => !known.has(pane)));
  const among = opened.filter((pane) => chats.tabs.includes(pane));
  if (own.tabs.length === 1) {
    const [pane] = among;
    if (pane === undefined) return [];
    if (among.length === 1) return [{ kind: "split", pane, paneGroup, edge: "right" }];
    // With several new views, move the chat out instead. If it was zoomed, zoom it again.
    const left: PaneEdit = { kind: "split", pane: CHAT, paneGroup, edge: "left" };
    return chats.zoomed === true ? [left, { kind: "zoom", pane: CHAT }] : [left];
  }
  const apart = had.length === 1 ? opened.filter((pane) => !among.includes(pane)) : [];
  if (apart.length === 0) return [];
  const joins = apart.map((pane): PaneEdit => ({ kind: "move", pane, paneGroup, before: null }));
  const shows = focused !== undefined && apart.includes(focused) ? focused : chats.active;
  // Pi already shows the last one moved.
  return shows === null || shows === apart.at(-1) ? joins : [...joins, { kind: "activate", pane: shows }];
}

/** Moves the chat out of its tabs, to their left. Ends a zoom first, so that both show. */
export function apartOf(tree: PaneNode): readonly PaneEdit[] {
  const chats = groupsOf(tree).find((group) => group.tabs.includes(CHAT));
  if (chats === undefined || chats.tabs.length === 1) return [];
  return [
    { kind: "zoom", pane: null },
    { kind: "split", pane: CHAT, paneGroup: chats.paneGroup, edge: "left" },
  ];
}
