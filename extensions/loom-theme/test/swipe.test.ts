import assert from "node:assert/strict";
import { it } from "node:test";
import { needsHelp } from "../edge-swipe.ts";
import { staysOpen } from "../swipe.ts";

it("leaves a row open that a finger pushed halfway, or flicked", () => {
  assert.equal(staysOpen(52, 0), true);
  assert.equal(staysOpen(51, 0), false);
  assert.equal(staysOpen(20, 1), true);
  assert.equal(staysOpen(80, -1), false);
});

it("leaves the browser its Back gesture, and Pi the swipes it follows itself", () => {
  assert.deepEqual(
    [0, 19, 20, 47, 48].map((x) => needsHelp(x, true)),
    [false, false, true, true, false],
  );
  assert.equal(needsHelp(0, false), true);
});
