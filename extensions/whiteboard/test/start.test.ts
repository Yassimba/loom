// Starting the sessions an agent proposed: a person reads the tasks in a real browser, and presses.
import assert from "node:assert/strict";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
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
import { type OpenedPage, openPage, owner, person } from "@earendil-works/pi-roam/v1/testing";
import { type BoardId, BoardKind } from "../contract.ts";
import { changed, drawn } from "../src/drawing.ts";
import { type Element, shown } from "../src/elements.ts";
import { BoardStore } from "../store.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const node = Number(process.versions.node.split(".")[0]);
const PANEL = `document.querySelector("[data-start-panel]")`;

describe("starting sessions from a board", { skip: node < 26 && "Roam's session workers need Node 26" }, () => {
  let page: OpenedPage;
  let board: BoardId;
  let home: SessionId;
  const root = <T>(act: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>, principal?: PiRoamPrincipal) =>
    page.server.host.root(act, context, ...(principal ? [{ principal }] : []));
  const asPerson = () => ({ kind: "person", person: page.as.person, name: page.as.name }) as const;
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
  const press = (label: string) => page.browser.evaluate(`[...${PANEL}.querySelectorAll("button")].find((one) => one.innerText.trim() === "${label}").click()`);
  const eventually = async <T>(what: string, look: () => Promise<T | undefined | false>): Promise<T> => {
    for (let tries = 0; tries < 100; tries++) {
      const found = await look();
      if (found) return found;
      await new Promise((next) => setTimeout(next, 100));
    }
    throw new Error(`waited for ${what}: ${JSON.stringify(await items())}`);
  };
  const shot = (name: string) => (process.env.SHOTS ? page.browser.screenshot(join(process.env.SHOTS, `${name}.png`)) : undefined);
  /** What was said to the agent of `session`. */
  const heard = (session: SessionId) =>
    root(async (ctx) => {
      const { list } = await ctx.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
      const row = (await until(list, ({ rows }) => rows.length > 0, ctx)).rows[0]!;
      const { main } = await ctx.get(AgentKind.contract, { workspace: session, thing: idOf(AgentKind, row)! });
      const feed = await ctx.get(AgentConversation, { session, conversation: (await until(main, (key) => key !== null, ctx))! });
      return JSON.stringify(await feed.entries!({ limit: 20 }, ctx));
    }, asPerson());

  before(async () => {
    page = await openPage({ plugins: [ROOT], as: owner, viewport: { width: 1300, height: 850, phone: false } }, context);
    await root(async (ctx) => {
      const things = await ctx.get(Things, {});
      const by = { kind: "person", person: page.as.person } as const;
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
    await page.open(`/at/w/${home}/-/~thing/${board}?app=pi.coding.app`);
    await page.browser.wait(`document.querySelector("[data-whiteboard] canvas")`);
  });
  after(() => page?.close(context));

  it("shows what an agent proposes, and drops it on Discard", async () => {
    assert.equal(await page.browser.evaluate(`${PANEL} === null`), true);
    await propose({ checkout: "Build the checkout." });
    await page.browser.wait(`${PANEL}?.innerText.includes("Start 1 session") && document.querySelector('[data-status="ready"]')`);
    await press("Discard");
    await page.browser.wait(`${PANEL} === null && !document.querySelector('[data-status="ready"]')`);
    await eventually("no task", async () => (await items()).every(({ task, sessions }) => !task && !sessions));
  });

  it("starts them as the person who pressed, with the tasks as that person left them", async () => {
    await propose({ checkout: "Build the checkout.", pay: "Add iDEAL." });
    await page.browser.wait(`${PANEL}?.innerText.includes("Start 2 sessions")`);
    await shot("start-panel");
    await page.browser.click("[data-start-panel] summary");
    await shot("start-panel-open");
    await page.browser.evaluate(`(() => {
      const area = ${PANEL}.querySelector("textarea");
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(area, "Build only the summary.");
      area.dispatchEvent(new Event("input", { bubbles: true }));
    })()`);
    await press("Start 2 sessions");
    const on = await eventually("both", async () => {
      const found = (await items()).filter(({ sessions }) => sessions?.length === 1);
      return found.length === 2 && found;
    });
    assert.ok(on.every(({ task }) => task === undefined));
    await page.browser.wait(`${PANEL} === null && document.querySelectorAll("[data-board-session]").length === 2`);
    await shot("started");
    const session = on.find(({ id }) => id === "checkout")!.sessions![0] as SessionId;
    const { name, parent } = await root(async (ctx) => (await ctx.get(Workspace, { workspace: session })).info.value, asPerson());
    const plan = await root(async (ctx) => (await ctx.get(Workspace, { workspace: home })).info.value, asPerson());
    assert.deepEqual([name, parent], ["Checkout", plan.parent]);
    const said = await eventually("its task", async () => {
      const text = await heard(session);
      return text.includes("Build only the summary.") && text;
    });
    assert.ok(said.includes("on: Payments") && said.includes("messages__send") && said.includes(home), said.slice(0, 1500));
    assert.ok(!said.includes("Build the checkout."));
  });

  const start = (principal: PiRoamPrincipal, id: string) =>
    root(
      async (ctx) => (await ctx.get(BoardKind.contract, { workspace: home, thing: board })).start!({ items: [{ id, task: "Write them." }] }, ctx),
      principal,
    );

  it("starts one session when two people press at once", async () => {
    await propose({ mail: "Write them." });
    await Promise.all([start(asPerson(), "mail"), start(asPerson(), "mail")]);
    assert.equal((await items()).find(({ id }) => id === "mail")!.sessions!.length, 1);
  });

  it("refuses someone who may draw here but make no session in the project", async () => {
    await propose({ mail: "Write them again." });
    const bob = await root((ctx) => person(page.server, { name: "Bob", in: [home] }, ctx));
    await assert.rejects(start({ kind: "person", person: bob.person, name: bob.name }, "mail"), /may not start sessions/);
    const mail = (await items()).find(({ id }) => id === "mail")!;
    assert.deepEqual([mail.task, mail.sessions!.length], ["Write them again.", 1]);
  });

  it("shows no errors", () => assert.deepEqual([page.browser.errors, page.server.errors], [[], []]));
});
