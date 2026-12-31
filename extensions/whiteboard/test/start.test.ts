import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import {
  type Ctx,
  BACKGROUND_CONTEXT as context,
  idOf,
  type PiRoamPrincipal,
  type SessionId,
  sessionOf,
  ThingsList,
  until,
  Workspace,
} from "@earendil-works/pi-roam/v1";
import { makeThing, makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentConversation, AgentKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { owner, type PagePerson, person, type TestServer, testServer } from "@earendil-works/pi-roam/v1/testing";
import { type BoardId, BoardKind } from "../contract.ts";
import { changed, drawn } from "../src/drawing.ts";
import { type Element, shown } from "../src/elements.ts";
import { BoardStore } from "../store.ts";
import { REPO } from "./copy.ts";

const node = Number(process.versions.node.split(".")[0]);

describe("starting sessions from a board", { skip: node < 26 && "Roam's session workers need Node 26" }, () => {
  let server: TestServer;
  let me: PagePerson;
  let board: BoardId;
  let home: SessionId;
  const root = <T>(act: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>, principal?: PiRoamPrincipal) =>
    server.host.root(act, context, ...(principal ? [{ principal }] : []));
  const elements = async (ctx: Ctx<PiRoamPrincipal>) =>
    (await (await ctx.get(BoardStore, {})).elements.ofBoard.page({ board }, 1000, ctx)).items.map(({ data }) => JSON.parse(data) as Element);
  const items = () => root(async (ctx) => shown(await elements(ctx)));
  const propose = (tasks: Readonly<Record<string, string>>) =>
    root(async (ctx) => {
      const next = changed(
        Object.entries(tasks).map(([id, task]) => ({ id, task })),
        await elements(ctx),
      );
      await (await ctx.get(BoardStore, {})).put({ board, elements: next.map((one) => JSON.stringify(one)) }, ctx);
    });
  const eventually = async <T>(what: string, look: () => Promise<T | undefined | false>): Promise<T> => {
    for (let tries = 0; tries < 100; tries++) {
      const found = await look();
      if (found) return found;
      await new Promise((next) => setTimeout(next, 100));
    }
    throw new Error(`waited for ${what}: ${JSON.stringify(await items())}`);
  };
  const heard = (session: SessionId) =>
    root(async (ctx) => {
      const { list } = await ctx.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
      const row = (await until(list, ({ rows }) => rows.length > 0, ctx)).rows[0]!;
      const { main } = await ctx.get(AgentKind.contract, { workspace: session, thing: idOf(AgentKind, row)! });
      const feed = await ctx.get(AgentConversation, { session, conversation: (await until(main, (key) => key !== null, ctx))! });
      return JSON.stringify(await feed.entries!({ limit: 20 }, ctx));
    }, me);

  before(async () => {
    server = await testServer({ plugins: [REPO] }, context);
    me = await owner(server, context);
    await root(async (ctx) => {
      const things = await ctx.get(Things, {});
      const by = { kind: "person", person: me.person } as const;
      const pi = await things.pi({}, ctx);
      home = sessionOf((await makeWorkspace(things, SessionWorkspace, { workspace: pi, name: "Plan", input: {}, by }, ctx)).workspace);
      board = (await makeThing(things, BoardKind, { workspace: home, name: "Shop", input: {}, by }, ctx)).thing;
      const box = { kind: "rectangle", w: 200, h: 100, color: "blue" } as const;
      const made = drawn(
        [
          { ...box, id: "checkout", x: 0, y: 0, text: "Checkout" },
          { ...box, id: "pay", x: 320, y: 0, text: "Payments" },
          { ...box, id: "mail", x: 0, y: 200, text: "Emails" },
        ],
        [],
      ).elements;
      await (await ctx.get(BoardStore, {})).put({ board, elements: made.map((one) => JSON.stringify(one)) }, ctx);
    });
  });
  after(() => server?.close(context));

  const start = (principal: PiRoamPrincipal, ...items: { id: string; task: string }[]) =>
    root(async (ctx) => (await ctx.get(BoardKind.contract, { workspace: home, thing: board })).start!({ items }, ctx), principal);

  it("starts them as the person who asked, with the tasks as that person left them", async () => {
    await propose({ checkout: "Build the checkout.", pay: "Add iDEAL." });
    await start(me, { id: "checkout", task: "Build only the summary." }, { id: "pay", task: "Add iDEAL." });
    const on = (await items()).filter(({ sessions }) => sessions?.length === 1);
    assert.deepEqual(on.map(({ id, task }) => [id, task]).sort(), [
      ["checkout", undefined],
      ["pay", undefined],
    ]);
    const session = on.find(({ id }) => id === "checkout")!.sessions![0] as SessionId;
    const infoOf = (workspace: SessionId) => root(async (ctx) => (await ctx.get(Workspace, { workspace })).info.value, me);
    const { name, parent } = await infoOf(session);
    assert.deepEqual([name, parent], ["Checkout", (await infoOf(home)).parent]);
    const said = await eventually("its task", async () => {
      const text = await heard(session);
      return text.includes("Build only the summary.") && text;
    });
    assert.ok(said.includes("on: Payments") && said.includes("messages__send") && said.includes(home), said.slice(0, 1500));
    assert.ok(!said.includes("Build the checkout."));
  });

  it("starts one session when two people press at once", async () => {
    await propose({ mail: "Write them." });
    const mail = { id: "mail", task: "Write them." };
    await Promise.all([start(me, mail), start(me, mail)]);
    assert.equal((await items()).find(({ id }) => id === "mail")!.sessions!.length, 1);
  });

  it("refuses someone who may draw here but make no session in the project", async () => {
    await propose({ mail: "Write them again." });
    const bob = await root((ctx) => person(server, { name: "Bob", in: [home] }, ctx));
    await assert.rejects(start(bob, { id: "mail", task: "Write them." }), /may not start sessions/);
    const mail = (await items()).find(({ id }) => id === "mail")!;
    assert.deepEqual([mail.task, mail.sessions!.length], ["Write them again.", 1]);
  });

  it("reports no errors", () => assert.deepEqual(server.errors, []));
});
