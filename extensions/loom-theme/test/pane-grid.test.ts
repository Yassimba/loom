import assert from "node:assert/strict";
import { it } from "node:test";
import type { PaneGroupId, PaneId, PaneNode } from "@earendil-works/pi-roam/v1/web/layout";
import { without } from "../pane-sizes.ts";

const group = (pane: string): PaneNode => ({ kind: "group", paneGroup: pane as PaneGroupId, tabs: [pane as PaneId], active: pane as PaneId, pending: null });
const row: PaneNode = { kind: "split", direction: "row", children: [group("a"), group("b"), group("c")], sizes: [0.5, 0.2, 0.3] };
const sizes = (...closed: string[]) => {
  const tree = without(row, closed as PaneId[]);
  return tree.kind === "split" && tree.sizes.map((size) => Number(size.toFixed(2)));
};

it("gives the room of a closed pane to the side before it, as Pi does", () => {
  assert.deepEqual(sizes("b"), [0.7, 0, 0.3]);
  assert.deepEqual(sizes("a"), [0, 0.7, 0.3]);
  assert.deepEqual(sizes("b", "c"), [1, 0, 0]);
  assert.deepEqual(sizes("a", "b"), [0, 0, 1]);
  assert.deepEqual(sizes(), [0.5, 0.2, 0.3]);
});
