import assert from "node:assert/strict";
import { it } from "node:test";
import { listOf, orderCss, placed } from "../order.ts";

it("puts a row before another, or last", () => {
  assert.deepEqual(placed(["a", "b", "c"], "c", "a"), ["c", "a", "b"]);
  assert.deepEqual(placed(["a", "b", "c"], "a", "c"), ["b", "a", "c"]);
  assert.deepEqual(placed(["a", "b", "c"], "a", undefined), ["b", "c", "a"]);
});

it("takes in a row from another list", () => {
  assert.deepEqual(placed(["a", "b"], "new", "b"), ["a", "new", "b"]);
  assert.deepEqual(placed([], "new", undefined), ["new"]);
});

it("keeps a row where it is", () => {
  assert.deepEqual(placed(["a", "b", "c"], "b", "c"), ["a", "b", "c"]);
  assert.deepEqual(placed(["a", "b", "c"], "b", "b"), ["a", "b", "c"]);
});

it("shows chats, projects and pins in their order, each in its own list", () => {
  const css = orderCss({
    [listOf("session", "w")]: ["b", "a"],
    [listOf("session", "p")]: ["a"],
    [listOf("place", "w")]: ["p"],
    [listOf("pinned", "")]: ["a"],
  });
  assert.deepEqual(css.split("\n"), [
    '[data-coding-level="w"]>ul>[data-coding-item="b"]{order:1}',
    '[data-coding-level="w"]>ul>[data-coding-item="a"]{order:2}',
    '[data-coding-level="p"]>ul>[data-coding-item="a"]{order:1}',
    '[data-coding-level="w"]>ul>[data-coding-item="p"]{order:2000000}',
    '[data-coding-pinned] [data-coding-pinned-item="a"]{order:1}',
  ]);
  assert.equal(orderCss({}), "");
});
