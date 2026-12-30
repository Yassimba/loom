import assert from "node:assert/strict";
import { it } from "node:test";
import type { PaneEdit, PaneGroup, PaneGroupId, PaneId, PaneNode } from "@earendil-works/pi-roam/v1/web/layout";
import { apartOf, mergeOf, openedOf, squeezed, standsOf } from "../merge.ts";

const id = (pane: string) => pane as PaneId;
const at = (group: string) => group as PaneGroupId;
const CHAT = "transcript";

/** A group `name` of `tabs`, the one marked `*` in use (else the first). */
function group(name: string, ...tabs: string[]): PaneGroup {
  const active = tabs.find((tab) => tab.endsWith("*")) ?? tabs[0] ?? null;
  const plain = (tab: string) => id(tab.replace("*", ""));
  return {
    kind: "group",
    paneGroup: at(name),
    tabs: tabs.map(plain),
    active: active === null ? null : plain(active),
    pending: null,
  };
}

function split(direction: "row" | "column", ...children: PaneNode[]): PaneNode {
  return { kind: "split", direction, children, sizes: children.map(() => 1 / children.length) };
}

const line = (first: string, second: string, direction: "row" | "column" = "row") =>
  ({ kind: "resize", direction, first: at(first), second: at(second), share: 0.1 }) as const;
const move = (pane: string, to: string, before: string | null): PaneEdit => ({
  kind: "move",
  pane: id(pane),
  paneGroup: at(to),
  before: before === null ? null : id(before),
});
const activate = (pane: string): PaneEdit => ({ kind: "activate", pane: id(pane) });

it("a side made narrower than 200 px is squeezed, the other never", () => {
  assert.equal(squeezed(600, 400, -399), undefined);
  assert.equal(squeezed(600, 400, -401), "first");
  assert.equal(squeezed(600, 400, 199), undefined);
  assert.equal(squeezed(600, 400, 201), "second");
  // Past the edge of the area.
  assert.equal(squeezed(600, 400, -700), "first");
});

it("a side already narrow stays a side while it is made wider", () => {
  assert.equal(squeezed(120, 900, 40), undefined);
  assert.equal(squeezed(900, 120, -40), undefined);
  assert.equal(squeezed(120, 900, -10), "first");
});

it("where the two have little room, a third of it is the limit, so the line has somewhere to stand", () => {
  assert.equal(squeezed(180, 180, -50), undefined);
  assert.equal(squeezed(180, 180, 50), undefined);
  assert.equal(squeezed(180, 180, -61), "first");
  assert.equal(squeezed(180, 180, 61), "second");
});

it("the line far left: the chat is a tab before the others, which keep showing what they showed", () => {
  const tree = split("row", group("c", CHAT), group("t", "tasks", "graph*"));
  assert.deepEqual(mergeOf(tree, line("c", "t"), "first"), {
    edits: [move(CHAT, "t", "tasks"), activate("graph")],
    shows: "graph",
    went: [CHAT],
  });
});

it("the line far right: the others are tabs after the chat, which shows", () => {
  const tree = split("row", group("c", CHAT), group("t", "tasks", "graph*"));
  assert.deepEqual(mergeOf(tree, line("c", "t"), "second"), {
    edits: [move("tasks", "c", null), move("graph", "c", null), activate(CHAT)],
    shows: CHAT,
    went: ["tasks", "graph"],
  });
});

it("the chat's tab is first also where it stood right of the others", () => {
  const tree = split("row", group("t", "tasks"), group("c", CHAT, "graph"));
  assert.deepEqual(mergeOf(tree, line("t", "c"), "first")?.edits, [move("tasks", "c", null), activate(CHAT)]);
  assert.deepEqual(mergeOf(tree, line("t", "c"), "second")?.edits, [move(CHAT, "t", "tasks"), move("graph", "t", "tasks"), activate("tasks")]);
  const last = split("row", group("t", "tasks"), group("c", "graph", CHAT));
  assert.deepEqual(mergeOf(last, line("t", "c"), "second")?.went, [CHAT, "graph"]);
});

it("stacked views all come along, and a stacked side takes them in the chat's group, else its top one", () => {
  const right = split("row", group("c", CHAT), split("column", group("t", "tasks"), group("s", "shell")));
  assert.deepEqual(mergeOf(right, line("c", "t"), "second")?.went, ["tasks", "shell"]);
  assert.deepEqual(mergeOf(right, line("c", "t"), "first")?.edits, [move(CHAT, "t", "tasks"), activate("tasks")]);
  const left = split("row", split("column", group("s", "shell"), group("c", CHAT)), group("t", "tasks"));
  assert.deepEqual(mergeOf(left, line("s", "t"), "second")?.edits, [move("tasks", "c", null), activate(CHAT)]);
});

it("only the two sides of the line merge, in the order they stand where neither has the chat", () => {
  const tree = split("row", group("c", CHAT), group("t", "tasks"), group("f", "files"));
  // Pi gives an emptied side's room to the one before it: the chat's width is put back, the room the other's.
  assert.deepEqual(mergeOf(tree, line("t", "f"), "first")?.edits, [move("tasks", "f", "files"), activate("files"), { ...line("c", "f"), share: 1 / 3 }]);
  assert.deepEqual(mergeOf(tree, line("t", "f"), "second")?.edits, [move("files", "t", null), activate("tasks")]);
  // Inside a stacked side.
  const nested = split("column", group("s", "shell"), tree);
  assert.deepEqual(mergeOf(nested, line("t", "f"), "first")?.went, ["tasks"]);
});

it("a line between stacked views, or one no longer there, merges nothing", () => {
  const tree = split("column", group("c", CHAT), group("t", "tasks"));
  assert.equal(mergeOf(tree, line("c", "t", "column"), "first"), undefined);
  assert.equal(mergeOf(tree, line("c", "t"), "first"), undefined);
  assert.equal(mergeOf(split("row", group("c", CHAT), group("t", "tasks")), line("c", "x"), "first"), undefined);
});

it("an app opened while merged joins the tabs, and takes the place of what shows only with the focus", () => {
  const merged = group("c", CHAT, "tasks*");
  const opened = split("row", merged, group("n", "files"));
  assert.deepEqual(openedOf(merged, opened, id("files")), [move("files", "c", null)]);
  assert.deepEqual(openedOf(merged, opened, id("tasks")), [move("files", "c", null), activate("tasks")]);
  // Stacked under it (the terminals), the same; already among the tabs, nothing to do.
  assert.deepEqual(openedOf(merged, split("column", merged, group("n", "shell")), id("shell")), [move("shell", "c", null)]);
  assert.deepEqual(openedOf(merged, group("c", CHAT, "tasks", "files*"), id("files")), []);
});

it("an app opened while the chat is alone stands beside it, wherever Pi put it", () => {
  const alone = group("c", CHAT);
  assert.deepEqual(openedOf(alone, group("c", CHAT, "tasks*"), id("tasks")), [{ kind: "split", pane: "tasks", paneGroup: "c", edge: "right" }]);
  assert.deepEqual(openedOf(alone, split("row", alone, group("n", "tasks")), id("tasks")), []);
  assert.deepEqual(openedOf(alone, split("column", alone, group("n", "shell")), id("shell")), []);
});

it("and so while other areas stand beside or under the chat", () => {
  const others = split("row", group("c", CHAT), group("s", "shell"));
  const over = split("row", group("c", CHAT, "tasks*"), group("s", "shell"));
  assert.deepEqual(openedOf(others, over, id("tasks")), [{ kind: "split", pane: "tasks", paneGroup: "c", edge: "right" }]);
  assert.deepEqual(openedOf(others, split("row", group("c", CHAT), group("s", "shell", "tasks*")), id("tasks")), []);
});

it("several opened at once are put in place together, the chat's hidden neighbours staying hidden", () => {
  const alone = group("c", CHAT);
  const both = group("c", CHAT, "tasks", "graph*");
  const left: PaneEdit = { kind: "split", pane: id(CHAT), paneGroup: at("c"), edge: "left" };
  assert.deepEqual(openedOf(alone, both, id("graph")), [left]);
  assert.deepEqual(openedOf(alone, { ...both, zoomed: true }, id(CHAT)), [left, { kind: "zoom", pane: id(CHAT) }]);
  const merged = group("c", CHAT, "tasks*");
  const opened = split("row", merged, group("n", "files"), group("m", "graph"));
  assert.deepEqual(openedOf(merged, opened, id("tasks")), [move("files", "c", null), move("graph", "c", null), activate("tasks")]);
});

it("a tab the person dragged out, a closed one, and two areas are left as they are", () => {
  const merged = group("c", CHAT, "tasks*", "graph");
  assert.deepEqual(openedOf(merged, split("row", group("c", CHAT, "graph"), group("n", "tasks")), id("tasks")), []);
  assert.deepEqual(openedOf(merged, split("row", group("n", CHAT), group("c", "tasks", "graph")), id(CHAT)), []);
  assert.deepEqual(openedOf(merged, group("c", CHAT, "graph*"), id("graph")), []);
  const two = split("row", group("c", CHAT), group("t", "tasks"));
  assert.deepEqual(openedOf(two, split("row", group("c", CHAT), group("t", "tasks", "files*")), id("files")), []);
});

it("pulled apart, the chat stands left and the rest keeps its tabs", () => {
  assert.deepEqual(apartOf(group("c", CHAT, "tasks*", "graph")), [
    { kind: "zoom", pane: null },
    { kind: "split", pane: CHAT, paneGroup: "c", edge: "left" },
  ]);
  assert.deepEqual(apartOf(group("c", CHAT)), []);
  assert.deepEqual(apartOf(group("t", "tasks")), []);
});

it("says what shows, what stands beside the chat, and whether that is hidden", () => {
  const drawn = [CHAT, "tasks", "graph"].map(id);
  const alone = group("c", CHAT);
  const two = group("t", "tasks", "graph*");
  const stands = (tree: PaneNode) => standsOf(tree, drawn);
  assert.deepEqual(stands(alone), { visible: [CHAT], beside: [], hidden: false });
  assert.deepEqual(stands(group("c", CHAT, "tasks*")), { visible: ["tasks"], beside: [], hidden: false });
  assert.deepEqual(stands(split("row", alone, two)), {
    visible: [CHAT, "graph"],
    beside: ["tasks", "graph"],
    hidden: false,
  });
  // One group shown alone: the chat's, or another.
  assert.deepEqual(stands(split("row", { ...alone, zoomed: true }, two)), {
    visible: [CHAT],
    beside: ["tasks", "graph"],
    hidden: true,
  });
  assert.deepEqual(stands(split("row", alone, { ...two, zoomed: true })), {
    visible: ["graph"],
    beside: ["tasks", "graph"],
    hidden: false,
  });
  // A view whose plugin is off keeps its place and is not drawn.
  assert.deepEqual(stands(split("row", group("c", CHAT, "off*"), group("o", "gone"))), {
    visible: [CHAT],
    beside: [],
    hidden: false,
  });
});
