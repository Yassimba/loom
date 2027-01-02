import assert from "node:assert/strict";
import { it } from "node:test";
import { convert, spread, squeezeOf } from "../spread.ts";

it("leaves marks where they belong when they fit", () => {
  assert.deepEqual(spread([20, 50, 180], [10, 10, 10], 200), [20, 50, 180]);
  assert.deepEqual(spread([], [], 200), []);
});

it("moves only the marks that would overlap, and keeps all on the strip", () => {
  assert.deepEqual(spread([50, 50, 150], [10, 10, 10], 200), [45, 55, 150]);
  assert.deepEqual(spread([0, 100, 200], [10, 20, 30], 200), [5, 100, 185]);
  assert.deepEqual(spread([200, 200], [10, 20], 200), [175, 190]);
});

it("leaves room between any number of marks", () => {
  assert.equal(squeezeOf([20, 20], 200), 1);
  assert.equal(squeezeOf(Array(60).fill(20), 200), 0.1);
});

it("converts between the chat and the strip, both ways", () => {
  const [chat, strip] = [
    [0, 900, 900, 1000],
    [0, 30, 60, 100],
  ];
  assert.equal(convert(450, chat, strip), 15);
  assert.equal(convert(950, chat, strip), 80);
  assert.equal(convert(80, strip, chat), 950);
  assert.equal(convert(-5, chat, strip), 0);
  assert.equal(convert(2000, chat, strip), 100);
});
