import assert from "node:assert/strict";
import { it } from "node:test";
import type { Bead } from "../contract.ts";
import { chainOf, linesOf, mapOf, neededLines, piecesOf, SIZE } from "../src/graph.ts";
import { moveOf } from "../src/moves.ts";

const bead = (id: string, blockedBy: string[] = [], group: Bead["group"] = "ready", project = "/a"): Bead => ({
  ...{ id, project, title: id, type: "task", priority: 2, status: "open", assignee: "", sessions: [], labels: [], updatedAt: "" },
  blockedBy,
  group,
});
const draw = (beads: Bead[], named = false) => mapOf(piecesOf(beads, linesOf(beads)), linesOf(beads), named);
const names = (keys: Iterable<string>) => [...keys].map((key) => key.split("\n")[1]).sort();

it("puts what comes first on the left, and leaves out what has no lines", () => {
  const beads = [bead("c", ["b"]), bead("b", ["a"]), bead("a"), bead("alone"), bead("late", ["closed"]), bead("closed", [], "done")];
  const { places } = draw(beads);
  assert.deepEqual(
    [...places].sort((one, two) => one.x - two.x).map(({ bead }) => bead.id),
    ["a", "b", "c"],
  );
});

it("keeps beads of the same name in two projects apart", () => {
  const beads = [bead("a"), bead("b", ["a"]), bead("a", [], "ready", "/b")];
  assert.deepEqual(linesOf(beads), [{ from: "/a\na", to: "/a\nb" }]);
  assert.equal(draw(beads).places.length, 2);
});

it("follows a chain both ways, but not to what only shares a part of it", () => {
  const beads = [bead("a"), bead("b", ["a"]), bead("c", ["b"]), bead("other", ["a"])];
  assert.deepEqual(names(chainOf("/a\nb", linesOf(beads))), ["a", "b", "c"]);
  // br refuses a circle, but a file that git merged can hold one.
  const circle = [bead("a", ["b"]), bead("b", ["a"])];
  assert.deepEqual(names(chainOf("/a\na", linesOf(circle))), ["a", "b"]);
  assert.equal(draw(circle).places.length, 2);
});

it("leaves out a line that others already tell", () => {
  const told = (beads: Bead[]) => neededLines(linesOf(beads)).map(({ from, to }) => [from, to].map((key) => key.split("\n")[1]).join(">"));
  assert.deepEqual(told([bead("a"), bead("b", ["a"]), bead("c", ["a", "b"]), bead("d", ["a", "c"])]), ["a>b", "b>c", "c>d"]);
  // Two ways to the same bead are both needed.
  assert.deepEqual(told([bead("a"), bead("b", ["a"]), bead("c", ["a"]), bead("d", ["b", "c"])]), ["a>b", "a>c", "b>d", "c>d"]);
  assert.equal(neededLines(linesOf([bead("a", ["b"]), bead("b", ["a"])])).length, 2);
});

it("runs a long line past the cards between its ends", () => {
  // From a to d it is three columns, with b and c in between.
  const beads = [bead("a"), bead("b", ["a"]), bead("c", ["b"]), bead("d", ["c", "a"])];
  const { places, routes } = draw(beads);
  const levels = routes.flatMap(({ path }) => [...path.matchAll(/ ([\d.-]+) H ([\d.-]+)/g)].map(([, y, right]) => ({ y: Number(y), right: Number(right) })));
  assert.ok(levels.length > 0);
  for (const { y, right } of levels)
    for (const place of places)
      if (Math.abs(place.x + SIZE.width - right) < 1) assert.ok(y < place.y || y > place.y + SIZE.height, `a line runs behind ${place.key}`);
});

it("puts all that can be done now in the first column", () => {
  const { places } = draw([bead("a"), bead("b", ["a"]), bead("c", ["b", "late"]), bead("late"), bead("d", ["c"])]);
  const x = Object.fromEntries(places.map((place) => [place.bead.id, place.x]));
  assert.equal(x.late, x.a);
  assert.ok(Number(x.a) < Number(x.b) && Number(x.b) < Number(x.c) && Number(x.c) < Number(x.d));
});

it("draws what hangs together as a block of its own, by project", () => {
  const beads = [
    ...[bead("a"), bead("x"), bead("b", ["a"]), bead("y", ["x"]), bead("alone")],
    ...[bead("a", [], "ready", "/b"), bead("b", ["a"], "blocked", "/b")],
  ];
  assert.deepEqual(
    piecesOf(beads, linesOf(beads)).map((piece) => piece.map(({ id }) => id).join("")),
    ["ab", "xy", "ab"],
  );
  const { places, names, width, height } = draw(beads, true);
  assert.deepEqual(
    names.map(({ project }) => project),
    ["/a", "/b"],
  );
  // Each block begins at the left, below the one before.
  const starts = places.filter(({ bead }) => bead.blockedBy.length === 0);
  assert.deepEqual(
    starts.map(({ x }) => x),
    [0, 0, 0],
  );
  const tops = [names[0]?.y, starts[0]?.y, starts[1]?.y, names[1]?.y, starts[2]?.y].map(Number);
  assert.deepEqual(
    tops,
    [...tops].sort((a, b) => a - b),
  );
  assert.equal(new Set(tops).size, 5);
  for (const { x, y } of places) assert.ok(x + SIZE.width <= width && y + SIZE.height <= height);
});

it("gives a drag a meaning only where br has one", () => {
  assert.equal(moveOf("ready", "working"), "start");
  assert.equal(moveOf("working", "ready"), "release");
  assert.equal(moveOf("you", "done"), "close");
  assert.equal(moveOf("done", "ready"), "reopen");
  for (const [from, to] of [
    ["blocked", "working"],
    ["blocked", "done"],
    ["ready", "blocked"],
    ["ready", "ready"],
    ["done", "done"],
  ] as const)
    assert.equal(moveOf(from, to), undefined, `${from} to ${to}`);
});
