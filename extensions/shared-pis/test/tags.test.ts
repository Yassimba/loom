// Tags on another Pi, brought to the Inbox here: two real Pis, with nothing between them made up but the connection.
import assert from "node:assert/strict";
import { cpSync } from "node:fs";
import { join, resolve } from "node:path";
import { after, before, describe, it } from "node:test";
import { BACKGROUND_CONTEXT, constant, sessionOf, withAbortSignal } from "@earendil-works/pi-roam/v1";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { owner, person, type TestServer, testServer } from "@earendil-works/pi-roam/v1/testing";
import { done, inbox, say, tag } from "../../person-tags/test/people.ts";
import { bringTags } from "../tags.ts";

const personTags = resolve(import.meta.dirname, "../../person-tags");
const over = new AbortController();
const ctx = withAbortSignal(over.signal, BACKGROUND_CONTEXT);

const node = Number(process.versions.node.split(".")[0]);
describe("tags on another Pi", { skip: node < 26 && "Roam's session workers need Node 26" }, () => {
  let mine: TestServer;
  let theirs: TestServer;
  before(async () => {
    [mine, theirs] = await Promise.all([testServer({ plugins: [] }, BACKGROUND_CONTEXT), testServer({ plugins: [personTags] }, BACKGROUND_CONTEXT)]);
  });
  after(async () => {
    over.abort();
    await Promise.all([mine?.close(BACKGROUND_CONTEXT), theirs?.close(BACKGROUND_CONTEXT)]);
  });

  /** What went wrong here. Roam also reports a wait of over five seconds, which starting the plugin takes on a slow computer. */
  const wrong = () => mine.errors.filter((it) => !(it.kind === "host" && it.error.kind === "unbound_long"));

  it("wait while the plugin for tags is off here, and come once it is on", async () => {
    const [yassin, orson] = await Promise.all([owner(mine, ctx), owner(theirs, ctx)]);
    const session = await theirs.host.root(async (ctx) => {
      const things = await ctx.get(Things, {});
      const by = { kind: "person", person: orson.person } as const;
      const made = await makeWorkspace(things, SessionWorkspace, { workspace: await things.pi({}, ctx), name: "Functions", input: {}, by }, ctx);
      return sessionOf(made.workspace);
    }, ctx);
    const me = await person(theirs, { name: "Yassin", in: [session], role: "viewer" }, ctx);
    void bringTags(mine.host, await theirs.client(me, ctx), "pi-1", constant({ [session]: "pi-1" }), ctx).catch(() => {});

    for (const text of [" one", " two"]) await say(theirs, session, orson, "people", [tag(me.person, "Yassin"), text]);
    await inbox(theirs, me, 2);
    assert.equal((await inbox(mine, yassin, 0)).length, 0);
    assert.deepEqual(wrong(), []);

    cpSync(personTags, join(mine.userRoot, "person-tags"), { recursive: true, filter: (path) => !path.includes("node_modules") });
    await mine.apply(ctx);
    const items = await inbox(mine, yassin, 2);
    assert.match(items[0].why, / tagged you in Functions\.$/);
    for (const { request } of items) await done(mine, yassin, request);
    await inbox(theirs, me, 0);
    assert.deepEqual(wrong(), []);
  });
});
