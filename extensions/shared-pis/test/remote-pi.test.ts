// One shared Pi over its whole life: the other Pi is a real one, and only the way in to it is made up.
import assert from "node:assert/strict";
import { after, afterEach, before, beforeEach, describe, it } from "node:test";
import { type Context, BACKGROUND_CONTEXT as ctx, type SessionId, sessionOf } from "@earendil-works/pi-roam/v1";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { owner, type PagePerson, person, type TestServer, testServer, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { say } from "../../person-tags/test/people.ts";
import type { ListedPi } from "../radius.ts";
import { RemotePi } from "../remote-pi.ts";

const ONLINE = { server: "pi-1", name: "studio.local", status: "online" } as ListedPi;

const node = Number(process.versions.node.split(".")[0]);
describe("a shared Pi", { skip: node < 26 && "Roam needs Node 26" }, () => {
  let theirs: TestServer;
  let me: PagePerson;
  let session: SessionId;
  let orson: PagePerson;
  before(async () => {
    theirs = await testServer({ plugins: [] }, ctx);
    orson = await owner(theirs, ctx);
    session = await theirs.host.root(async (ctx) => {
      const things = await ctx.get(Things, {});
      const by = { kind: "person", person: orson.person } as const;
      const made = await makeWorkspace(things, SessionWorkspace, { workspace: await things.pi({}, ctx), name: "Functions", input: {}, by }, ctx);
      return sessionOf(made.workspace);
    }, ctx);
    me = await person(theirs, { name: "Yassin", in: [session], role: "viewer" }, ctx);
  });
  after(() => theirs?.close(ctx));

  let remote: RemotePi;
  let asked: string[];
  let here: string[];
  let signsOut: boolean;
  let cut: () => void;
  let beside: Context | undefined;
  let changed: () => void;
  beforeEach(() => {
    asked = [];
    here = [];
    signsOut = true;
    changed = () => {};
    remote = new RemotePi(ONLINE, {
      enter: async () => ({
        origin: "https://pi-1.example",
        cookie: "door=1",
        async signIn() {
          asked.push("in");
          return `token-${asked.length}`;
        },
        async signOut(token) {
          asked.push(`out ${token}`);
          return signsOut;
        },
        async connect(token) {
          asked.push(`connect ${token}`);
          const host = await theirs.client(me, ctx);
          return { host, closed: new Promise((lost) => (cut = lost)), close: () => {} };
        },
      }),
      here: async () => new Set(here),
      connected: async (_host, ctx) => {
        beside = ctx;
      },
      changed: () => changed(),
    });
  });
  afterEach(() => remote.unlisted());

  const becomes = (done: () => boolean) =>
    new Promise<void>((found) => {
      changed = () => done() && found();
      changed();
    });
  const online = () => becomes(() => remote.state.status === "online" && remote.state.owner !== ONLINE.name);
  const signedOut = async () => {
    while (!asked.at(-1)?.startsWith("out")) await new Promise((next) => setTimeout(next, 10));
  };

  it("shows its sessions and whose it is, and gives a way in", async () => {
    assert.equal(await remote.way(ctx), null);
    remote.listed(ONLINE, ctx);
    assert.equal(remote.state.status, "connecting");
    await online();
    assert.deepEqual(
      remote.state.sessions.map(({ name }) => name),
      ["Functions"],
    );
    assert.deepEqual(remote.state.claims, [session]);
    assert.partialDeepStrictEqual(await remote.way(ctx), { cookie: "door=1", token: "token-1", person: me.person });
  });

  it("claims no place of this Pi", async () => {
    here = [session];
    remote.listed(ONLINE, ctx);
    await online();
    assert.deepEqual(remote.state.claims, []);
  });

  it("connects again with the same sign-in after a lost connection", async () => {
    remote.listed(ONLINE, ctx);
    await online();
    cut();
    await becomes(() => remote.state.status === "failed");
    assert.ok(beside?.abortSignal?.aborted, "what ran beside the connection ends with it");
    assert.equal(remote.state.sessions.length, 1, "what is known of it stays");
    await assert.rejects(remote.search("x", 1, ctx), /failed/);
    await online();
    assert.deepEqual(asked, ["in", "connect token-1", "connect token-1"]);
  });

  it("forgets all of it once it is not shared any more, and starts anew when it is again", async () => {
    remote.listed(ONLINE, ctx);
    await online();
    remote.unlisted();
    assert.deepEqual([remote.state.sessions, remote.state.claims], [[], []]);
    await signedOut();
    assert.equal(await remote.way(ctx), null);
    remote.listed(ONLINE, ctx);
    await online();
    assert.deepEqual(asked, ["in", "connect token-1", "out token-1", "in", "connect token-4"]);
  });

  it("uses a sign-in again that could not be ended", async () => {
    signsOut = false;
    remote.listed(ONLINE, ctx);
    await online();
    remote.unlisted();
    remote.listed(ONLINE, ctx);
    await online();
    assert.deepEqual(asked, ["in", "connect token-1", "out token-1", "connect token-1"]);
  });

  it("keeps its sessions while it is off", async () => {
    remote.listed(ONLINE, ctx);
    await online();
    remote.listed({ ...ONLINE, status: "offline" }, ctx);
    await signedOut();
    assert.deepEqual([remote.state.status, remote.state.sessions.length, remote.state.claims.length], ["offline", 1, 1]);
  });

  it("reads a session it still holds open, but not once access to it is taken back", async () => {
    await say(theirs, session, orson, "agent", ["Use a cable model."]);
    remote.listed(ONLINE, ctx);
    await online();
    const asks = async () => (await remote.read({ session }, ctx)).entries.flatMap(({ role, text }) => (role === "user" ? [text] : []));
    assert.deepEqual(await asks(), ["Use a cable model."]);
    await say(theirs, session, orson, "agent", ["Or not."]);
    assert.deepEqual(await asks(), ["Use a cable model.", "Or not."]);
    await say(theirs, session, orson, "people", ["Rob, which one do you want?"]);
    assert.partialDeepStrictEqual((await remote.read({ session }, ctx)).entries.at(-1), { author: orson.name, text: "Rob, which one do you want?" });
    const things = await thingsStore(theirs.host, ctx);
    await things.unsetRole({ workspace: session, party: { kind: "person", person: me.person } }, ctx);
    await assert.rejects(remote.read({ session }, ctx), /no access/);
  });
});
