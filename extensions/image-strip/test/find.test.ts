import assert from "node:assert/strict";
import { it } from "node:test";
import type { EntryRecord } from "@earendil-works/pi-roam/v1/worker";
import { findImages, hashOf, type ReadKept } from "../src/find.ts";

const calls = (id: number, ...made: [call: string, args: object][]) =>
  ({
    id,
    model: [{ role: "assistant", timestamp: id * 10, content: made.map(([call, args]) => ({ type: "toolCall", id: call, name: "read", arguments: args })) }],
  }) as unknown as EntryRecord;
const result = (id: number, call: string, ...types: string[]) =>
  ({
    id,
    model: [{ role: "toolResult", toolCallId: call, timestamp: id * 10, content: types.map((type) => ({ type, mimeType: "image/png", data: "" })) }],
  }) as unknown as EntryRecord;
const none: ReadKept = async () => [];
const sent = (id: number) => ({ id, model: [{ role: "user", content: [{ type: "image", mimeType: "image/png", data: "" }] }] }) as unknown as EntryRecord;

/** Pages of two entries, the newest first. */
const pagesOf =
  (...entries: EntryRecord[]) =>
  async (at = 0) => {
    const items = entries.toReversed().slice(at, at + 2);
    return at + 2 < entries.length ? { items, next: at + 2 } : { items };
  };
const chat = pagesOf(sent(1), calls(2, ["a", { path: "shots/home.png" }], ["b", {}]), result(3, "a", "text", "image"), result(4, "b", "image", "image"));

it("finds each image that an agent looked at, with the name of its file", async () => {
  const { images, last, steps, messages } = await findImages(chat, none, 0);
  assert.equal(last, 4);
  assert.deepEqual(messages, [1]);
  assert.deepEqual(
    steps,
    ["t:20", "a", "b"].map((id) => ({ id, entry: 2, at: 20 })),
  );
  assert.ok(images.every(({ step }) => step === 2));
  assert.deepEqual(
    images.map(({ place, name, at }) => [place.entry, place.part, name, at]),
    [
      [4, 0, undefined, 40],
      [4, 1, undefined, 40],
      [3, 1, "home.png", 30],
    ],
  );
});

it("looks only at what is new, but finds the name of an image whose call it had seen", async () => {
  assert.deepEqual(await findImages(chat, none, 4), { images: [], steps: [], messages: [], last: 4 });
  const { images } = await findImages(pagesOf(calls(2, ["a", { path: "/x/late.png" }]), result(3, "a", "image")), none, 2);
  assert.deepEqual(
    images.map(({ name }) => name),
    ["late.png"],
  );
});

it("finds what a script looked at, once, also if the script gave it to the agent", async () => {
  const content = ["given", "other"].map((data) => ({ type: "image", mimeType: "image/png", data }));
  const answer = { id: 3, model: [{ role: "toolResult", toolName: "codemode", toolCallId: "s", timestamp: 30, content }] } as unknown as EntryRecord;
  const looked = [
    { key: "s/c1 0", hash: hashOf("given"), mimeType: "image/png", at: 21, path: "/x/given.png" },
    { key: "s/c2 0", hash: hashOf("quiet"), mimeType: "image/png", at: 22 },
  ];
  const { images } = await findImages(pagesOf(calls(2, ["s", {}]), answer), async (_entry, script) => (script === "s" ? looked : []), 0);
  assert.deepEqual(
    images.map(({ place, name, step, at }) => [place.part, place.kept, name, step, at]),
    [
      [1, undefined, undefined, 2, 30],
      [0, "s/c1 0", "given.png", 2, 21],
      [1, "s/c2 0", undefined, 2, 22],
    ],
  );
});
