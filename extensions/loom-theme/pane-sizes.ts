import type { PaneGroup, PaneId, PaneNode } from "@earendil-works/pi-roam/v1/web/layout";

const groupsOf = (node: PaneNode): readonly PaneGroup[] => (node.kind === "group" ? [node] : node.children.flatMap(groupsOf));

export const allClosing = (node: PaneNode, panes: readonly PaneId[]) => groupsOf(node).every((group) => group.tabs.every((pane) => panes.includes(pane)));

/** `tree` with no room for `panes`. As in Pi's own close, the side before them gets it, else the side after. */
export function without(tree: PaneNode, panes: readonly PaneId[]): PaneNode {
  if (tree.kind === "group") return tree;
  const gone = tree.children.map((child) => allClosing(child, panes));
  const sizes = tree.sizes.map((size, at) => (gone[at] ? 0 : size));
  tree.sizes.forEach((size, at) => {
    if (!gone[at]) return;
    const before = gone.lastIndexOf(false, at);
    const heir = before === -1 ? gone.indexOf(false) : before;
    if (heir !== -1) sizes[heir] = sizes[heir]! + size;
  });
  return { ...tree, sizes: gone.includes(false) ? sizes : tree.sizes, children: tree.children.map((child) => without(child, panes)) };
}
