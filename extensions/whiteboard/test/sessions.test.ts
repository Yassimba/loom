import assert from "node:assert/strict";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import {
  type Ctx,
  BACKGROUND_CONTEXT as context,
  epochNow,
  MyMarks,
  type PersonId,
  type PiRoamPrincipal,
  Question,
  type SessionId,
  SIGN_IN_STORAGE,
  sessionOf,
} from "@earendil-works/pi-roam/v1";
import { makeThing, makeWorkspace, setRowFacts, Things } from "@earendil-works/pi-roam/v1/server";
import { SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import { ReadAt, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { agentAsks, Browser, type OpenedPage, openPage, owner, person, ROOT_CONVERSATION } from "@earendil-works/pi-roam/v1/testing";
import { type BoardId, BoardKind } from "../contract.ts";
import { changed, drawn } from "../src/drawing.ts";
import { type Element, type Shown, shown } from "../src/elements.ts";
import { BoardStore } from "../store.ts";
import { REPO } from "./copy.ts";

const node = Number(process.versions.node.split(".")[0]);
const VIEWPORT = { width: 1400, height: 850, phone: false };

describe("sessions on a board", { skip: node < 26 && "Roam's session workers need Node 26" }, () => {
  let page: OpenedPage;
  let other: Browser;
  let bob: PersonId;
  let board: BoardId;
  let home: SessionId;
  let pay: SessionId;
  let stock: SessionId;
  const shot = (browser: Browser, name: string) => (process.env.SHOTS ? browser.screenshot(join(process.env.SHOTS, `${name}.png`)) : undefined);
  const chip = (session: string) => `document.querySelector('[data-board-session="${session}"]')`;
  const elements = async (ctx: Ctx<PiRoamPrincipal>) =>
    (await (await ctx.get(BoardStore, {})).elements.ofBoard.page({ board }, 1000, ctx)).items.map(({ data }) => JSON.parse(data) as Element);
  const items = (): Promise<readonly Shown[]> =>
    page.server.host.root(async (ctx) => {
      const { items } = await (await ctx.get(BoardStore, {})).elements.ofBoard.page({ board }, 1000, ctx);
      return shown(items.map(({ data }) => JSON.parse(data) as Element));
    }, context);
  const until = async <T>(what: string, look: () => Promise<T | undefined | false>): Promise<T> => {
    for (let tries = 0; tries < 80; tries++) {
      const found = await look();
      if (found) return found;
      await new Promise((next) => setTimeout(next, 100));
    }
    throw new Error(`waited for ${what}: ${JSON.stringify(await items())}`);
  };

  before(async () => {
    page = await openPage({ plugins: [REPO], as: owner, viewport: VIEWPORT, ownServer: "two browsers share it" }, context);
    const { token } = await page.server.host.root(async (ctx) => {
      const things = await ctx.get(Things, {});
      const by = { kind: "person", person: page.as.person } as const;
      const workspace = await things.pi({}, ctx);
      const session = async (name: string) => sessionOf((await makeWorkspace(things, SessionWorkspace, { workspace, name, input: {}, by }, ctx)).workspace);
      [home, pay, stock] = [await session("Plan"), await session("Add iDEAL"), await session("Count the stock")];
      board = (await makeThing(things, BoardKind, { workspace: home, name: "Shop", input: {}, by }, ctx)).thing;
      const made = drawn(
        [
          { kind: "rectangle", id: "checkout", x: 0, y: 0, w: 240, h: 120, text: "Checkout", color: "blue", sessions: [pay] },
          { kind: "rectangle", id: "warehouse", x: 0, y: 260, w: 240, h: 120, text: "Warehouse", color: "green" },
        ],
        [],
      ).elements;
      await (await ctx.get(BoardStore, {})).put({ board, elements: made.map((one) => JSON.stringify(one)) }, ctx);
      const { person: his, name } = await person(page.server, { name: "Bob", in: [home] }, ctx);
      bob = his;
      const signIn = { person: his, name, provider: "test", subject: his, label: "browser test", kind: "browser" } as const;
      return (await ctx.get(SignIns, {})).issue(signIn, ctx);
    }, context);
    other = await Browser.start();
    await other.open(`${page.origin}/_pi-roam/signed-in`);
    await other.size(VIEWPORT);
    await other.evaluate(`localStorage.setItem(${JSON.stringify(SIGN_IN_STORAGE)}, ${JSON.stringify(token)})`);
    await page.open(`/at/w/${home}/-/~thing/${board}?app=pi.coding.app`);
    await other.open(`${page.origin}/at/w/${home}/t/${board}`);
  });
  after(async () => {
    try {
      await other?.close();
    } finally {
      await page?.close(context);
    }
  });

  it("shows a session's name and what it is doing, live", async () => {
    await page.browser.wait(
      `${chip(pay)}?.dataset.status === "quiet" && ${chip(pay)}.textContent.includes("AI") && ${chip(pay)}.textContent.includes("Add iDEAL")`,
    );
    for (const attention of ["working", "failed"] as const) {
      await page.server.host.root(
        async (ctx) => setRowFacts(await ctx.get(Things, {}), SessionWorkspace, { row: pay, touchedAt: epochNow(), attention }, ctx),
        context,
      );
      await page.browser.wait(`${chip(pay)}.dataset.status === "${attention}" && ${chip(pay)}.textContent.includes("${attention}")`);
      await shot(page.browser, `sessions-${attention}`);
    }
  });

  it("tells no name to someone without a role in it", async () => {
    await other.wait(`${chip(pay)}?.dataset.status === "private"`);
    assert.equal(await other.evaluate(`document.body.innerHTML.includes("Add iDEAL") || ${chip(pay)}.textContent.includes("AI")`), false);
    await shot(other, "sessions-private");
  });

  const drag = (session: string, to: string) =>
    page.browser.evaluate(`(() => {
      const data = new DataTransfer();
      const row = document.querySelector('[data-coding-row="${session}"]');
      row.dispatchEvent(new DragEvent("dragstart", { bubbles: true, dataTransfer: data }));
      const at = ${to};
      const canvas = document.querySelector("[data-whiteboard] canvas.interactive");
      const over = { bubbles: true, cancelable: true, dataTransfer: data, clientX: at.x, clientY: at.y };
      const taken = !canvas.dispatchEvent(new DragEvent("dragover", over));
      canvas.dispatchEvent(new DragEvent("drop", over));
      return taken;
    })()`);

  it("puts a session dragged from the sidebar on the item under it, for everyone", async () => {
    const at = `(() => { const { x, y } = ${chip(pay)}.getBoundingClientRect(); return { x: x - 60, y: y + 300 }; })()`;
    assert.equal(await drag(stock, at), true);
    const warehouse = await until("the session on the item", async () => (await items()).find(({ id, sessions }) => id === "warehouse" && sessions));
    assert.deepEqual(warehouse.sessions, [stock]);
    await page.browser.wait(chip(stock));
    await other.wait(chip(stock));
    await shot(page.browser, "sessions-dropped");
    const middle = `(() => { const { x, y } = ${chip(pay)}.getBoundingClientRect(); return { x: x - 60, y: y + 50 }; })()`;
    await drag(stock, middle);
    const checkout = await until("both on one box", async () => (await items()).find(({ id, sessions }) => id === "checkout" && sessions?.length === 2));
    assert.equal(checkout.h, 120);
    await new Promise((next) => setTimeout(next, 300));
    await shot(page.browser, "sessions-two");
  });

  it("gives one dropped on an empty spot an item of its own, and takes one off", async () => {
    const before = (await items()).length;
    const corner = `(() => { const { right, bottom } = document.querySelector("[data-whiteboard]").getBoundingClientRect(); return { x: right - 60, y: bottom - 110 }; })()`;
    await drag(home, corner);
    await until("the new item", async () => (await items()).length === before + 1);
    await page.browser.wait(chip(home));
    await shot(page.browser, "sessions-card");
    await page.browser.evaluate(`[...document.querySelectorAll('[aria-label="Take Count the stock off this item"]')].at(-1).click()`);
    await until("it to be off", async () => (await items()).some(({ id, sessions }) => id === "warehouse" && !sessions));
  });

  it("shows whose each session is by one color for each person, and their name", async () => {
    const [refund, invoice] = await page.server.host.root(async (ctx) => {
      const things = await ctx.get(Things, {});
      const parent = await things.pi({}, ctx);
      const by = { kind: "person", person: bob } as const;
      const session = async (name: string) =>
        sessionOf((await makeWorkspace(things, SessionWorkspace, { workspace: parent, name, input: {}, by }, ctx)).workspace);
      const made = [await session("Refund"), await session("Invoice")] as const;
      const item = { kind: "rectangle", id: "billing", x: 0, y: 150, w: 240, h: 80, text: "Billing", color: "violet", sessions: made } as const;
      const { elements: next } = drawn([item], await elements(ctx));
      await (await ctx.get(BoardStore, {})).put({ board, elements: next.map((one) => JSON.stringify(one)) }, ctx);
      return made;
    }, context);
    const look = (browser: Browser, session: string) =>
      browser.evaluate<[string, string]>(
        `(() => { const open = ${chip(session)}.querySelector("button"); return [getComputedStyle(open).backgroundColor, open.getAttribute("aria-label")]; })()`,
      );
    await page.browser.wait(`${chip(invoice)}?.querySelector("button").getAttribute("aria-label") === "Invoice, Bob"`);
    const [mine, his, too] = [await look(page.browser, pay), await look(page.browser, refund), await look(page.browser, invoice)];
    assert.equal(his[0], too[0]);
    assert.notEqual(mine[0], his[0]);
    assert.doesNotMatch(mine[1], /,/, "your own says no name");
    await other.wait(`${chip(refund)}?.querySelector("button").getAttribute("aria-label") === "Refund"`);
    await until("his color", async () => (await look(other, refund))[0] === mine[0]);
    await page.browser.evaluate(`${chip(refund)}.querySelector("button").focus()`);
    await shot(page.browser, "owners-markers");
    await page.browser.evaluate("document.activeElement.blur()");
  });

  it("lists who waits for you, those who need you first", async () => {
    const { browser } = page;
    await browser.wait(`document.body.innerText.includes("1 to check")`);
    const as = { principal: { kind: "person", person: page.as.person, name: page.as.name } } as const;
    const { host } = page.server;
    await host.root(async (ctx) => (await ctx.get(MyMarks, {})).set({ workspace: home, row: home, mark: ReadAt.name, value: 1 }, ctx), context, as);
    await host.root(async (ctx) => {
      const summary = { run: "idle", busy: 0, answeredAt: epochNow(), main: ROOT_CONVERSATION } as const;
      await setRowFacts(await ctx.get(Things, {}), SessionWorkspace, { row: home, attention: "none", summary }, ctx);
      await (await ctx.get(BoardStore, {})).put(
        { board, elements: changed([{ id: "warehouse", sessions: { add: [stock] } }], await elements(ctx)).map((one) => JSON.stringify(one)) },
        ctx,
      );
    }, context);
    await agentAsks(host, stock, Question, { input: { question: "Count the boxes too?" }, why: "To go on" }, context);
    await browser.wait(`${chip(stock)}?.dataset.status === "needs-you" && document.body.innerText.includes("to check")`);
    await shot(browser, "sessions-asking");
    await browser.evaluate(`[...document.querySelectorAll("[data-whiteboard] button")].find((one) => one.textContent.includes("to check")).click()`);
    await browser.wait(`document.querySelector("[data-waiting-list]")`);
    await new Promise((next) => setTimeout(next, 400));
    await shot(browser, "sessions-waiting");
    const rows = await browser.evaluate<string[]>(
      `[...document.querySelectorAll("[data-waiting-list] button")].map((one) => one.dataset.why + " " + one.innerText)`,
    );
    assert.match(rows[0]!, /^needs-you [\s\S]*Count the stock[\s\S]*Warehouse/);
    assert.match(rows[1]!, /^failed [\s\S]*Add iDEAL[\s\S]*Checkout/);
    await browser.call("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
    await browser.wait(`!document.querySelector("[data-waiting-list]")`);
  });

  it("leaves the menu free of its tools and markers", async () => {
    const menu = `document.querySelector('[data-whiteboard] [data-testid="main-menu-trigger"]').click()`;
    const covering = `["[role=toolbar]", "[data-sessions]"].map((one) => getComputedStyle(document.querySelector("[data-whiteboard] > " + one)).visibility)`;
    await page.browser.evaluate(menu);
    await page.browser.wait(`document.querySelector("[data-whiteboard] .dropdown-menu")`);
    assert.deepEqual(await page.browser.evaluate(covering), ["hidden", "hidden"]);
    await page.browser.evaluate(menu);
    await page.browser.wait(`!document.querySelector("[data-whiteboard] .dropdown-menu")`);
  });

  it("shows them as little workers to who chose that, and to nobody else", async () => {
    const { browser } = page;
    const choose = async (item: string) => {
      await browser.evaluate(`document.querySelector('[data-whiteboard] [data-testid="main-menu-trigger"]').click()`);
      await browser.wait(`[...document.querySelectorAll("[data-whiteboard] .dropdown-menu button")].some((one) => one.textContent.includes("${item}"))`);
      const covered = `getComputedStyle(document.querySelector("[data-whiteboard] > [role=toolbar]")).visibility`;
      assert.equal(await browser.evaluate(covered), "hidden", "the tools leave the menu free");
      await shot(browser, "sessions-menu");
      await browser.evaluate(
        `[...document.querySelectorAll("[data-whiteboard] .dropdown-menu button")].find((one) => one.textContent.includes("${item}")).click()`,
      );
    };
    await choose("Robots");
    await browser.wait(`${chip(stock)}.closest("[data-workers]") && ${chip(stock)}.textContent.includes("Hey!")`);
    await new Promise((next) => setTimeout(next, 500));
    await shot(browser, "sessions-workers");
    const order = `[...document.querySelectorAll("[data-whiteboard] .dropdown-menu button")].map((one) => one.textContent.trim())`;
    await browser.evaluate(`document.querySelector('[data-whiteboard] [data-testid="main-menu-trigger"]').click()`);
    await browser.wait(`${order}.includes("Robots")`);
    assert.deepEqual((await browser.evaluate<string[]>(order)).filter((name) => name !== "").slice(-2), ["Robots", "Help"]);
    await browser.evaluate(`document.querySelector('[data-whiteboard] [data-testid="main-menu-trigger"]').click()`);
    assert.equal(await other.evaluate(`document.querySelector("[data-workers]") === null`), true);
    const robot = `${chip(pay)}.querySelector("svg")`;
    await browser.evaluate(`void (window.before = ${robot})`);
    await page.server.host.root(
      async (ctx) => setRowFacts(await ctx.get(Things, {}), SessionWorkspace, { row: pay, touchedAt: epochNow(), attention: "working" }, ctx),
      context,
    );
    await browser.wait(`${chip(pay)}.dataset.status === "working"`);
    assert.equal(await browser.evaluate(`window.before === ${robot}`), false, "its next move starts from the beginning");
    await page.open(`/at/w/${home}/-/~thing/${board}?app=pi.coding.app`);
    await browser.wait(`${chip(stock)}?.closest("[data-workers]")`);
    await choose("Robots");
    await browser.wait(`!document.querySelector("[data-workers]")`);
  });

  it("stays with its item when the board moves, and stays large enough to see from afar", async () => {
    const { browser } = page;
    const gap = `(() => { const a = ${chip(pay)}.getBoundingClientRect(); const s = document.querySelector("[data-whiteboard]").style; return Math.round((a.x - document.querySelector("[data-whiteboard]").getBoundingClientRect().x - parseFloat(s.getPropertyValue("--board-x"))) / s.getPropertyValue("--board-zoom")) || 0; })()`;
    const before = await browser.evaluate(gap);
    const at = await browser.evaluate<{ x: number; y: number }>(`document.querySelector("[data-whiteboard]").getBoundingClientRect().toJSON()`);
    const wheel = (deltaX: number, deltaY: number, modifiers = 0) =>
      browser.call("Input.dispatchMouseEvent", { type: "mouseWheel", x: at.x + 300, y: at.y + 100, deltaX, deltaY, modifiers });
    await wheel(80, 60);
    await new Promise((next) => setTimeout(next, 400));
    assert.equal(await browser.evaluate(gap), before);
    const on = await browser.evaluate<{ right: number; y: number }>(`${chip(pay)}.getBoundingClientRect().toJSON()`);
    await browser.call("Input.dispatchMouseEvent", { type: "mouseWheel", x: on.right - 20, y: on.y + 10, deltaX: 0, deltaY: 50 });
    await browser.wait(`${chip(pay)}.getBoundingClientRect().y < ${on.y - 20}`);
    await browser.call("Input.dispatchMouseEvent", { type: "mouseMoved", x: on.right - 20, y: on.y - 30 });
    await browser.wait(`${chip(pay)}.matches(":hover")`);
    await new Promise((next) => setTimeout(next, 300));
    await shot(browser, "sessions-hover");
    await until("the board far away", async () => {
      await wheel(0, 40, 2);
      return browser.evaluate<boolean>(`Number(document.querySelector("[data-whiteboard]").style.getPropertyValue("--board-zoom")) < 0.45`);
    });
    const corner = (await browser.evaluate<number>(gap)) as number;
    assert.ok(corner > 120 && corner < 300, `on the right corner of its box: ${corner}`);
    const size = await browser.evaluate<number>(`${chip(pay)}.getBoundingClientRect().width`);
    assert.ok(size > 20 && size < 24, `${size} pixels wide on screen`);
    if (!process.env.SHOTS) return;
    await browser.evaluate(`[...document.querySelectorAll("button")].find((one) => one.textContent === "Scroll back to content")?.click()`);
    await new Promise((next) => setTimeout(next, 800));
    await shot(browser, "sessions-far");
  });

  it("opens the session", async () => {
    await page.browser.evaluate(`${chip(pay)}.querySelector("button").click()`);
    await page.browser.wait(`location.pathname.includes("${pay}")`);
  });

  it("shows no errors", () => assert.deepEqual([page.browser.errors, other.errors, page.server.errors], [[], [], []]));
});
