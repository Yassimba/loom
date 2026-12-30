import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import { type KindServer, kindServer, refused, within } from "@earendil-works/pi-roam/v1/testing";
import { BoardKind, PART_MAX } from "../contract.ts";
import { whiteboard } from "../plugin.ts";
import whiteboardServer from "../server.ts";
import { drawn } from "../src/drawing.ts";
import { type Element, edited } from "../src/elements.ts";
import { BoardStore, ERASED_MAX } from "../store.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const note = (id: string) => drawn([{ kind: "note", id, x: 0, y: 0, text: "" }], []).elements[0]!;
const sent = (...elements: Element[]) => ({ elements: elements.map((one) => JSON.stringify(one)) });

let k: KindServer<typeof BoardKind>;
beforeEach(async () => {
  k = await kindServer({ name: whiteboard.name, root: ROOT, server: whiteboardServer }, BoardKind, context);
});
afterEach(() => k.close());

it("keeps the newer of two edits, and of two at once the one every page picks", async () => {
  const ann = await k.person("Ann");
  const board = await k.thingIn(k.pi);
  await k.holding(ann, k.pi, board, async (ref, ctx) => {
    const first = note("a");
    assert.deepEqual(await ref.put!(sent(first), ctx), ["a"]);
    const low = { ...edited(first, { x: 1 }), versionNonce: 10 };
    const high = { ...edited(first, { x: 2 }), versionNonce: 20 };
    assert.deepEqual(await ref.put!(sent(high), ctx), ["a"]);
    assert.deepEqual(await ref.put!(sent(low), ctx), ["a"]);
    assert.deepEqual(await ref.put!(sent(high), ctx), []);
    assert.deepEqual(await ref.put!(sent(first), ctx), []);
    const { rows } = await until(ref.elements!, ({ rows }) => rows[0]?.nonce === 10, within("the edit that wins", ctx));
    assert.equal((JSON.parse(rows[0]!.data) as Element).x, 1);
  });
});

it("forgets the oldest erased elements, never one on the board", async () => {
  const ann = await k.person("Ann");
  const board = await k.thingIn(k.pi);
  await k.holding(ann, k.pi, board, async (ref, ctx) => {
    await ref.put!(sent(note("kept")), ctx);
    const gone = Array.from({ length: ERASED_MAX + 5 }, (_, at) => edited(note(`gone-${at}`), { isDeleted: true }));
    for (let from = 0; from < gone.length; from += 400) await ref.put!(sent(...gone.slice(from, from + 400)), ctx);
    const rows = await ref.readElements!({}, ctx);
    assert.equal(rows.length, ERASED_MAX + 1);
    assert.ok(rows.some(({ id }) => id === "kept"));
  });
});

it("lets someone who may only look see the board, and change nothing", async () => {
  const ann = await k.person("Ann");
  const eve = await k.person("Eve");
  const board = await k.thingIn(k.pi);
  await k.role(k.pi, board, { kind: "person", person: eve.person }, "viewer");
  await k.holding(ann, k.pi, board, (ref, ctx) => ref.put!(sent(note("a")), ctx));
  await k.holding(eve, k.pi, board, async (ref, ctx) => {
    assert.equal((await ref.readElements!({}, ctx)).length, 1);
    assert.deepEqual([ref.put, ref.putFile, ref.pictured], [undefined, undefined, undefined]);
  });
});

it("refuses what is no element", async () => {
  const ann = await k.person("Ann");
  const board = await k.thingIn(k.pi);
  await k.holding(ann, k.pi, board, async (ref, ctx) => {
    for (const data of ["nonsense", "null", '{"id":"a"}', '{"id":"","version":1,"versionNonce":1}'])
      await refused(ref.put!({ elements: [data] }, ctx), "invalid");
  });
});

it("takes everything of a board along when it goes", async () => {
  const ann = await k.person("Ann");
  const board = await k.thingIn(k.pi);
  await k.holding(ann, k.pi, board, async (ref, ctx) => {
    await ref.put!(sent(note("a")), ctx);
    await ref.putFile!({ id: "image", type: "image/png", part: 0, parts: 1, data: "x".repeat(PART_MAX) }, ctx);
  });
  await k.host.root(async (ctx) => {
    const store = await ctx.get(BoardStore, {});
    assert.ok(await store.file({ board, id: "image", part: 0 }, ctx));
    await store.drop({ board }, ctx);
    assert.equal(await store.file({ board, id: "image", part: 0 }, ctx), null);
    assert.equal((await store.elements.ofBoard.page({ board }, 10, ctx)).items.length, 0);
  }, context);
});
