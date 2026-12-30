import assert from "node:assert/strict";
import { it } from "node:test";
import { Areas, WANT_MS } from "../areas.ts";

const SHOWN = { visible: [], beside: [], hidden: false, grid: undefined };

it("answers the area linked last, and the one before once that goes", () => {
  const areas = new Areas<string>();
  const [a, b] = [{}, {}];
  let told = 0;
  areas.subscribe(() => told++);
  assert.equal(areas.now().link, undefined);
  const unlinkA = areas.link(a, "a's tabs", {
    visible: ["side:x"],
    beside: ["side:y"],
    hidden: true,
    grid: undefined,
  });
  const unlinkB = areas.link(b, "b's tabs", SHOWN);
  assert.equal(areas.now().link?.tabs, "b's tabs");
  assert.equal(told, 2);
  unlinkB();
  assert.deepEqual(areas.now().link, {
    key: a,
    tabs: "a's tabs",
    visible: ["side:x"],
    beside: ["side:y"],
    hidden: true,
    grid: undefined,
  });
  unlinkA();
  // Taken back twice: once.
  unlinkA();
  assert.equal(areas.now().link, undefined);
  assert.equal(told, 4);
});

it("keeps an area linked while any of its parts links it", () => {
  const areas = new Areas<string>();
  const a = {};
  const first = areas.link(a, "old", SHOWN);
  const second = areas.link(a, "new", SHOWN);
  first();
  assert.equal(areas.now().link?.tabs, "new");
  second();
  assert.equal(areas.now().link, undefined);
});

it("keeps a hide asked for until it is taken, for a moment only", () => {
  const areas = new Areas<string>();
  const [a, b] = [{}, {}];
  assert.equal(areas.take(a, 1000), false);
  areas.want(a, 1000);
  assert.equal(areas.take(b, 1001), false);
  assert.equal(areas.take(a, 1500), true);
  // Taken once.
  assert.equal(areas.take(a, 1500), false);
  // Too late, it is forgotten; and so is one taken back.
  areas.want(a, 1000);
  assert.equal(areas.take(a, 1000 + WANT_MS + 1), false);
  areas.want(a, 1000);
  areas.want(a, null);
  assert.equal(areas.take(a, 1001), false);
});

it("answers the opener of the session frame mounted last", () => {
  const areas = new Areas<string>();
  const calls: string[] = [];
  const off = areas.opener(() => calls.push("first"));
  areas.opener(() => calls.push("second"));
  areas.now().opener?.();
  off();
  areas.now().opener?.();
  assert.deepEqual(calls, ["second", "second"]);
});
