import assert from "node:assert/strict";
import { it } from "node:test";
import { graphOf } from "../agent-graph/nodes.ts";

it("puts projects, sessions and subagents beside each other, with no two cards in one place", () => {
  const session = (id: string, project: string, subagents: string[] = []) => ({
    id,
    project,
    name: id,
    status: "quiet" as const,
    subagents: subagents.map((name) => ({ id: name, name, status: "working" as const })),
  });
  const { nodes, edges } = graphOf([session("a", "shop", ["one", "two"]), session("b", "home"), session("c", "shop")], new Map([["shop", "Webshop"]]));
  const at = Object.fromEntries(nodes.map(({ id, position }) => [id, [position.x, position.y]]));
  assert.deepEqual(at, {
    shop: [0, 72],
    a: [300, 36],
    "a/one": [600, 0],
    "a/two": [600, 72],
    c: [300, 144],
    home: [0, 216],
    b: [300, 216],
  });
  assert.equal(nodes.find(({ id }) => id === "shop")?.data.name, "Webshop");
  assert.deepEqual(
    edges.map(({ source, target }) => [source, target]),
    [
      ["a", "a/one"],
      ["a", "a/two"],
      ["shop", "a"],
      ["shop", "c"],
      ["home", "b"],
    ],
  );
});
