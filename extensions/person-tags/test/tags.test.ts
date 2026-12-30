import assert from "node:assert/strict";
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, before, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type SessionId, sessionOf } from "@earendil-works/pi-roam/v1";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
  ids,
  owner as machineOwner,
  type PagePerson,
  person,
  TEST_MODEL_PROVIDER,
  type TestServer,
  testModelProvider,
  testServer,
} from "@earendil-works/pi-roam/v1/testing";
import { done, inbox, say, tag } from "./people.ts";

// Roam builds no plugin whose folder holds the running Roam, as this repo's node_modules does: test a copy.
const plugin = mkdtempSync(join(tmpdir(), "loom-tags-"));
cpSync(resolve(import.meta.dirname, ".."), plugin, { recursive: true });

let t: TestServer;
let yassin: PagePerson;
let anna: PagePerson;
let ben: PagePerson;
let stranger: PagePerson;
let session: SessionId;

const node = Number(process.versions.node.split(".")[0]);
describe("tags", { skip: node < 26 && "Roam's session workers need Node 26" }, () => {
  before(async () => {
    t = await testServer({ plugins: [plugin, TEST_MODEL_PROVIDER] }, context);
    yassin = await machineOwner(t, context);
    session = await t.host.root(async (ctx) => {
      const things = await ctx.get(Things, {});
      const pi = await things.pi({}, ctx);
      const provider = await testModelProvider(t, { workspace: pi, by: yassin, script: ["Hi.", "Hi.", "Hi.", "Hi."] }, context);
      const input = { model: { provider, model: ids.model("faux-1"), thinking: "off" } } as const;
      const by = { kind: "person", person: yassin.person } as const;
      return sessionOf((await makeWorkspace(things, SessionWorkspace, { workspace: pi, name: "Launch", input, by }, ctx)).workspace);
    }, context);
    anna = await person(t, { name: "Anna", in: [session], role: "participant" }, context);
    ben = await person(t, { name: "Ben", in: [session], role: "viewer" }, context);
    stranger = await person(t, { name: "Sam" }, context);
  });

  after(async () => {
    await t?.close(context);
    rmSync(plugin, { recursive: true, force: true });
  });

  it("puts a tag in the Inbox of the person it names, until they press Done", async () => {
    await say(t, session, anna, "agent", [tag(yassin.person, "Yassin"), " can you check this?"]);
    const [item] = await inbox(t, yassin, 1);
    assert.equal(item.description, "@Yassin can you check this?");
    assert.equal(item.asker, "Anna");
    assert.equal(item.why, "Anna tagged you.");
    await done(t, yassin, item.request);
    assert.equal((await inbox(t, yassin, 0)).length, 0);
  });

  it("puts a tag from chat between people there too", async () => {
    await say(t, session, yassin, "people", ["lunch, ", tag(anna.person, "Anna"), "?", " really".repeat(50)]);
    const [item] = await inbox(t, anna, 1);
    assert.match(item.description, /^lunch, @Anna\? really .{170,180}…$/);
    await done(t, anna, item.request);
  });

  it("gives each tagged person an item of their own, also beside someone without access", async () => {
    await say(t, session, anna, "people", [
      tag(stranger.person, "Sam"),
      tag(yassin.person, "Yassin"),
      tag(ben.person, "Ben"),
      tag(ben.person, "Ben"),
      " ship it?",
    ]);
    const [item] = await inbox(t, yassin, 1);
    await done(t, yassin, item.request);
    const [still] = await inbox(t, ben, 1);
    await done(t, ben, still.request);
    assert.equal((await inbox(t, stranger, 0)).length, 0);
    assert.deepEqual(t.errors, []);
  });

  it("ignores a person who tags themself", async () => {
    await say(t, session, yassin, "people", [tag(yassin.person, "Yassin"), " remember the milk"]);
    await say(t, session, anna, "people", [tag(yassin.person, "Yassin"), " later"]);
    const [item, ...more] = await inbox(t, yassin, 1);
    assert.equal(item.description, "@Yassin later");
    assert.deepEqual(more, []);
    await done(t, yassin, item.request);
  });
});
