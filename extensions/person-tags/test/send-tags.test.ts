import assert from "node:assert/strict";
import { after, afterEach, before, beforeEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type PersonId, uuidv7 } from "@earendil-works/pi-roam/v1";
import { ChatEntry } from "@earendil-works/pi-roam/v1/sessions";
import { TEST_MODEL_PROVIDER, type TestHarness, type TestServer, testHarness, testServer } from "@earendil-works/pi-roam/v1/testing";
import { ROOT_CONVERSATION_ID } from "@earendil-works/pi-roam/v1/worker";
import type { OpenHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import type { Tags } from "../contract.ts";
import { isNewSession, sendUnsentTags } from "../send-tags.ts";
import { tag } from "./people.ts";

const skip = Number(process.versions.node.split(".")[0]) < 26 && "Roam's session workers need Node 26";
const anna = uuidv7() as PersonId;
const yassin = uuidv7() as PersonId;
let server: TestServer;
let harness: TestHarness;
let durable: OpenHarness["durable"];

before(async () => {
  if (skip) return;
  server = await testServer({ plugins: [TEST_MODEL_PROVIDER] }, context);
});
beforeEach(async () => {
  if (skip) return;
  harness = await testHarness(server, { plugins: [] }, context);
  durable = (await harness.harness(context)).durable;
});
afterEach(async () => harness?.close(context));
after(async () => {
  await server?.close(context);
});

async function say(said: string) {
  const { type, subject, label } = tag(yassin, "Yassin");
  const data = { author: { kind: "person", person: anna, name: "Anna" }, said, mentions: [{ type, subject, label, at: 0, end: 0 }] } as const;
  const conversation = await durable.conversation(ROOT_CONVERSATION_ID, context);
  assert.ok(conversation);
  await conversation.commit(
    (tx) => conversation.admit(tx, { type: "write", requestId: uuidv7(), entry: { kind: ChatEntry.kind, data: data as never } }),
    context,
  );
}

async function sentBy(send: (tags: Tags) => void = () => {}, isNew = false) {
  const texts: string[] = [];
  const deliver = async (tags: Tags) => {
    send(tags);
    texts.push(tags.text);
  };
  await sendUnsentTags(durable, { send: deliver, isNew, firstLive: () => undefined }, context);
  return texts;
}

it("sends each tag once, also one that was lost in a crash", { skip }, async () => {
  await say("before the plugin was on");
  assert.deepEqual(await sentBy(), []);
  await say("one");
  await say("two");
  await say("three");
  const lost = ({ text }: Tags) => assert.notEqual(text, "two");
  assert.deepEqual(await sentBy(lost), ["one", "three"]);
  assert.deepEqual(await sentBy(), ["two", "three"]);
  assert.deepEqual(await sentBy(), []);
});

it("reads a session from its start only when it is new", { skip }, async () => {
  assert.ok(isNewSession(harness.session));
  assert.ok(!isNewSession("01a00000-0000-7000-8000-000000000000" as typeof harness.session));
  await say("the first message");
  assert.deepEqual(await sentBy(undefined, true), ["the first message"]);
});
