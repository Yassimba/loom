import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { type Context, BACKGROUND_CONTEXT as ctx, withAbortSignal } from "@earendil-works/pi-roam/v1";
import { Looks } from "../looks.ts";

const MINUTE = 60_000;
let end: AbortController;
let live: Context;
beforeEach(() => {
  end = new AbortController();
  live = withAbortSignal(end.signal, ctx);
});
afterEach(() => end.abort());

const settle = async () => {
  for (let i = 0; i < 20; i++) await null;
};

/** Radius answers a look once `answer` is called. */
function looking() {
  const looks = new Looks();
  const answers: ((failed?: Error) => void)[] = [];
  const look = () => new Promise<void>((done, fail) => answers.push((failed) => (failed ? fail(failed) : done())));
  void looks.run(look, live).catch(() => {});
  const answer = async (failed?: Error) => {
    answers.at(-1)?.(failed);
    await settle();
  };
  return { looks, answer, count: () => answers.length };
}

test("a sign-in that comes late is looked at once, not at the next turn", async () => {
  const { looks, answer, count } = looking();
  await answer();
  assert.equal(count(), 1);
  void looks.now();
  await settle();
  assert.equal(count(), 2);
});

test("a sign-in during a look is looked at after it", async () => {
  const { looks, answer, count } = looking();
  let seen = false;
  void looks.now().then(() => (seen = true));
  await answer();
  assert.deepEqual([count(), seen], [2, false], "the look that ran may have missed it");
  await answer();
  assert.deepEqual([count(), seen], [2, true]);
});

test("everyone who asks at once shares one look", async () => {
  const { looks, answer, count } = looking();
  await answer();
  const all = Promise.all(Array.from({ length: 50 }, () => looks.now()));
  await settle();
  await answer();
  await all;
  assert.equal(count(), 2);
});

test("it looks every 5 minutes by itself, and sooner after a failure", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  t.mock.method(console, "warn", () => {});
  const { answer, count } = looking();
  await answer();
  t.mock.timers.tick(5 * MINUTE - 1);
  await settle();
  assert.equal(count(), 1);
  t.mock.timers.tick(1);
  await settle();
  assert.equal(count(), 2);
  await answer(Error("no network"));
  t.mock.timers.tick(MINUTE);
  await settle();
  assert.equal(count(), 3);
});

test("a look that failed keeps nobody waiting", async (t) => {
  t.mock.method(console, "warn", () => {});
  const { looks, answer } = looking();
  await answer(Error("no network"));
  const asked = looks.now();
  await settle();
  await answer(Error("no network"));
  await asked;
});
