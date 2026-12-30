// Two areas of a session made one, and one made two, as plain rules over Pi's pane tree: which side of the line
// between two areas a drag squeezes (`squeezed`), the edits that make its tabs the other side's (`mergeOf`), where a
// view opened since stands (`openedOf`), the edits that put the chat back beside the rest (`apartOf`), and what of it
// all shows (`standsOf`). The edits
// are Pi's own (`PaneEdit`), which the session's host applies and keeps. Nothing of Pi or React runs in it (types
// only); merge.tsx acts on it.

import type { PaneEdit, PaneGroup, PaneId, PaneNode, PaneSplit } from "@earendil-works/pi-roam/v1/web/layout";

/** The chat's pane in a session's area (Coding's `TRANSCRIPT`). */
export const CHAT = "transcript" as PaneId;

/** The chat's group shown alone, the views beside it kept out of sight: Pi's own "Zoom pane". */
export const ALONE: readonly PaneEdit[] = [{ kind: "zoom", pane: CHAT }];

/** Under this width (px) a side dragged narrower is squeezed. */
export const LEAST = 200;

/** The side of a line: the one left of it, or the one right of it. */
export type Side = "first" | "second";

/** Pi's edit for a line moved between two sides, each named by its first group. */
export type LineEdit = Extract<PaneEdit, { readonly kind: "resize" }>;

/**
 * The side a line moved by `moved` px (right: above 0) squeezes, the sides `first` and `second` px wide before: the
 * one made narrower, once under `LEAST`, or under a third of the two's room where that is less, so a line between two
 * narrow sides still has somewhere to stand.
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
 * What an area laid out as `tree` shows (`visible`: each group's own pane, a zoomed group's alone), the views `beside`
 * the chat's group, and whether those are `hidden` (the chat's group zoomed). Only the panes `drawn` count: one whose
 * plugin is off keeps its place in the tree.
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

/** The row whose line `edit` moves (the lowest holding its two groups in two children), with those children's places. */
function rowOf(tree: PaneNode, edit: LineEdit): { readonly row: PaneSplit; readonly at: { readonly [side in Side]: number } } | undefined {
  if (tree.kind === "group" || edit.direction !== "row") return undefined;
  const holding = (group: LineEdit["first"]) => tree.children.findIndex((child) => groupsOf(child).some((each) => each.paneGroup === group));
  const at = { first: holding(edit.first), second: holding(edit.second) };
  if (at.first === -1 || at.second === -1) return undefined;
  if (at.first === at.second) return rowOf(tree.children[at.first]!, edit);
  return tree.direction === "row" ? { row: tree, at } : undefined;
}

/**
 * What makes `side` of the line `edit` moves in `tree` tabs of the other side: the `edits`, in order, the pane that
 * `shows` there after (the one that did before), and the panes that `went`. The chat's side comes first among the
 * tabs, the chat before its companions; two sides without it keep the order they stood in. A side of several groups
 * takes the tabs in the chat's group, else its first. `undefined` where the line is not between two sides of a row.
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
  // Each tab moved shows as it lands: the one that showed there again.
  edits.push({ kind: "activate", pane: shows });
  // Pi gives the room of a side gone to the one before it. Where that is a third one, it keeps the width it had.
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
 * The edits that put the views opened since `before` where they belong, `now` being the tree with them and `focused`
 * the pane with the focus. While everything was one area of tabs they join it, and what showed goes on showing unless
 * one of them took the focus. While the chat was alone in its group they stand beside it: Pi puts a view among the
 * chat's tabs where the chat's group is the one that last took a view, as it is after a merge whose tabs were closed.
 * Nothing else is moved.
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
    // Several: the chat leaves them their group. Where it was shown alone, the views beside it hidden, it still is.
    const left: PaneEdit = { kind: "split", pane: CHAT, paneGroup, edge: "left" };
    return chats.zoomed === true ? [left, { kind: "zoom", pane: CHAT }] : [left];
  }
  const apart = had.length === 1 ? opened.filter((pane) => !among.includes(pane)) : [];
  if (apart.length === 0) return [];
  const joins = apart.map((pane): PaneEdit => ({ kind: "move", pane, paneGroup, before: null }));
  const shows = focused !== undefined && apart.includes(focused) ? focused : chats.active;
  // The last one moved shows as it lands.
  return shows === null || shows === apart.at(-1) ? joins : [...joins, { kind: "activate", pane: shows }];
}

/**
 * The edits that put the chat back to the left of what shares its group (a zoom ended first, so both show); none where
 * nothing does.
 */
export function apartOf(tree: PaneNode): readonly PaneEdit[] {
  const chats = groupsOf(tree).find((group) => group.tabs.includes(CHAT));
  if (chats === undefined || chats.tabs.length === 1) return [];
  return [
    { kind: "zoom", pane: null },
    { kind: "split", pane: CHAT, paneGroup: chats.paneGroup, edge: "left" },
  ];
}
