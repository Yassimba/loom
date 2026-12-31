import assert from "node:assert/strict";
import { it } from "node:test";
import { shared } from "../src/shared.ts";

const counted = (compares: boolean) => {
  let measured = 0;
  return shared(async () => ++measured, { compares });
};

it("measures again only when the last value is too old for the one who asks", async () => {
  const read = counted(false);
  assert.deepEqual(await Promise.all([read(60_000), read(60_000)]), [1, 1]);
  assert.deepEqual([await read(60_000), await read(0), await read(60_000)], [1, 2, 2]);
});

it("takes a baseline first when it compares with the previous measurement", async () => {
  const read = counted(true);
  assert.deepEqual([await read(0), await read(0)], [2, 3]);
});
