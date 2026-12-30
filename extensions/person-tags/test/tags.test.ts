import assert from "node:assert/strict";
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, before, describe, it } from "node:test";
import {
  type Ctx,
  BACKGROUND_CONTEXT as context,
  idOf,
  type PersonId,
  type PiRoamPrincipal,
  Request,
  type RequestId,
  RequestInbox,
  type SessionId,
  sessionOf,
  type ThingId,
  ThingsList,
  until,
  uuidv7,
  withTicks,
} from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { PartyMention } from "@earendil-works/pi-roam/v1/mentions";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentConversation, AgentKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
  ids,
  owner as machineOwner,
  type PagePerson,
  person,
  TEST_MODEL_PROVIDER,
  type TestServer,
  testModelProvider,
  testServer,
  within,
} from "@earendil-works/pi-roam/v1/testing";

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
    await say(anna, "agent", [tag(yassin.person, "Yassin"), " can you check this?"]);
    const [item] = await inbox(yassin, 1);
    assert.equal(item.description, "@Yassin can you check this?");
    assert.equal(item.asker, "Anna");
    assert.equal(item.why, "Anna tagged you.");
    await done(yassin, item.request);
    assert.equal((await inbox(yassin, 0)).length, 0);
  });

  it("puts a tag from chat between people there too", async () => {
    await say(yassin, "people", ["lunch, ", tag(anna.person, "Anna"), "?", " really".repeat(50)]);
    const [item] = await inbox(anna, 1);
    assert.match(item.description, /^lunch, @Anna\? really .{170,180}…$/);
    await done(anna, item.request);
  });

  it("gives each tagged person an item of their own, also beside someone without access", async () => {
    await say(anna, "people", [tag(stranger.person, "Sam"), tag(yassin.person, "Yassin"), tag(ben.person, "Ben"), tag(ben.person, "Ben"), " ship it?"]);
    const [item] = await inbox(yassin, 1);
    await done(yassin, item.request);
    const [still] = await inbox(ben, 1);
    await done(ben, still.request);
    assert.equal((await inbox(stranger, 0)).length, 0);
    assert.deepEqual(t.errors, []);
  });

  it("ignores a person who tags themself", async () => {
    await say(yassin, "people", [tag(yassin.person, "Yassin"), " remember the milk"]);
    await say(anna, "people", [tag(yassin.person, "Yassin"), " later"]);
    const [item, ...more] = await inbox(yassin, 1);
    assert.equal(item.description, "@Yassin later");
    assert.deepEqual(more, []);
    await done(yassin, item.request);
  });
});

function done(who: PagePerson, request: RequestId) {
  return as(who, async (ctx) => (await ctx.get(Request, { request })).answer?.({ answer: {} }, ctx));
}

function tag(person: PersonId, label: string) {
  return { kind: "mention", type: PartyMention.name, subject: { kind: "person", person }, label } as const;
}

async function say(who: PagePerson, to: "agent" | "people", parts: (string | ReturnType<typeof tag>)[]) {
  await as(who, async (ctx) => {
    const things = await ctx.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
    const [row] = (await until(things.list, (list) => list.rows.length > 0, within("the agent", ctx))).rows;
    const agent = await ctx.get(AgentKind.contract, { workspace: session, thing: idOf(AgentKind, row) as ThingId });
    const conversation = (await until(agent.main, (key) => key !== null, within("the conversation", ctx))) as ConversationKey;
    const feed = await ctx.get(AgentConversation, { session, conversation });
    await withTicks(feed, "send")?.submit({ parts, whenBusy: "steer", to, requestId: uuidv7() }, ctx);
  });
}

/** What waits in `who`'s Inbox, once it is `count` items. */
function inbox(who: PagePerson, count: number) {
  return as(who, async (ctx) => {
    const held = await ctx.get(RequestInbox, {});
    const watching = await held.revision.watch(ctx);
    try {
      for (;;) {
        const seen = held.revision.value;
        const { rows } = await held.actionablePage({ limit: 10 }, ctx);
        if (rows.length === count) return rows;
        await until(held.revision, (now) => now !== seen, within(`${count} Inbox items`, ctx));
      }
    } finally {
      await watching.stop();
    }
  });
}

async function as<T>(who: PagePerson, run: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>): Promise<T> {
  return (await t.client(who, context)).root(run, context);
}
