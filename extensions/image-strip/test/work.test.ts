import assert from "node:assert/strict";
import { it } from "node:test";
import type { EpochMs } from "@earendil-works/pi-roam/v1";
import { imagesByLine, type Seen } from "../src/work.ts";

const step = (id: string, entry: number) => ({ id, entry, at: (entry * 10) as EpochMs });
const own = (call: string, entry: number): Seen => ({ call, step: entry, at: entry * 10 + 5 });
const reviewer = (at: number): Seen => ({ call: "x", step: 3, at, agent: "reviewer" });
/** 1 message, 2 and 4 calls, 6 answer, 7 message, 8 and 10 calls. */
const chat = { steps: [step("a", 2), step("b", 4), step("t:60", 6), step("c", 8), step("d", 10)], messages: [1, 7] };
const placed = (images: Seen[], lines: string[], all = chat) =>
  [
    ...imagesByLine(
      images,
      lines.map((each) => ({ step: each })),
      all,
    ),
  ].map(([line, seen]) => [line.step, seen.map((image) => images.indexOf(image))]);

it("puts each image under the line of its own work", () => {
  assert.deepEqual(placed([own("d", 10), own("c", 8), own("a", 2)], ["t:60", "d"]), [
    ["d", [0, 1]],
    ["t:60", [2]],
  ]);
});

it("puts an image under the newest line while the page is ahead", () => {
  assert.deepEqual(placed([own("d", 10)], ["b", "e"]), [["e", [0]]]);
});

it("leaves out an image whose line is not in the page", () => {
  assert.deepEqual(placed([own("a", 2)], ["d"]), []);
});

it("puts an image under its own step when each step has a line", () => {
  const parallel = { ...chat, steps: [step("a", 2), step("b", 2)] };
  assert.deepEqual(placed([own("b", 2), own("a", 2)], ["a", "b"], parallel), [
    ["b", [0]],
    ["a", [1]],
  ]);
});

it("puts a subagent's image under what the agent did at that time, also after it had stopped", () => {
  assert.deepEqual(placed([reviewer(85), reviewer(65), reviewer(25)], ["b", "d"]), [
    ["d", [0]],
    ["b", [1, 2]],
  ]);
});
