import assert from "node:assert/strict";
import { it } from "node:test";
import type { Reading } from "../contract.ts";
import { downloads, KEPT, remember } from "../src/history.ts";

const FULL = { used: 1, total: 1 };
const reading = (seconds: number, down = 0): Reading => ({ at: seconds * 1000, cpu: 0, memory: FULL, disk: FULL, network: { down, up: 0 } });

it("keeps the last three minutes, and one reading for two pages that ask at once", () => {
  let known: Reading[] = [];
  for (let at = 0; at <= KEPT; at++) known = remember(remember(known, reading(at * 3)), reading(at * 3));
  assert.deepEqual([known.length, known[0]?.at, known.at(-1)?.at], [KEPT, 3_000, KEPT * 3_000]);
});

it("starts a new line after a pause", () => {
  assert.deepEqual(remember([reading(0), reading(3)], reading(60)), [reading(60)]);
});

it("draws downloads against the fastest one, and background chatter low", () => {
  assert.deepEqual(downloads([reading(0, 1_000_000), { ...reading(3), network: null }, reading(6, 4_000_000)]), [25, 0, 100]);
  assert.deepEqual(downloads([reading(0, 5_000)]), [5]);
});
