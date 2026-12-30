// Swiping a chat's row to archive it, on a real page: on a phone and with a trackpad, in Pi's sidebar and in Threads'.
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, before, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { DESKTOP, owner as machineOwner, type OpenedPage, openPage, PHONE, TEST_MODEL_PROVIDER } from "@earendil-works/pi-roam/v1/testing";
import { archives } from "../swipe.ts";

const root = resolve(import.meta.dirname, "../../..");
const node = Number(process.versions.node.split(".")[0]);
const NAMES = ["Alpha", "Bravo", "Charlie", "Delta"] as const;

it("archives a row pushed far, or flicked", () => {
  assert.equal(archives(120, 300, 0), true);
  assert.equal(archives(119, 300, 0), false);
  assert.equal(archives(60, 300, 1), true);
  assert.equal(archives(40, 300, 1), false);
});

describe("a swipe on a chat's row", { skip: node < 26 && "Roam needs Node 26" }, () => {
  // Roam builds no plugin whose folder holds the running Roam, as this repo's node_modules does: test a copy.
  const folder = mkdtempSync(join(tmpdir(), "loom-swipe-"));
  let page: OpenedPage;
  let chats: Record<(typeof NAMES)[number], WorkspaceId>;
  const run = (expression: string) => page.browser.evaluate(expression);
  const row = (name: (typeof NAMES)[number]) => `document.querySelector('[data-coding-row="${chats[name]}"]')`;
  const boxOf = async (name: (typeof NAMES)[number]) => {
    await page.browser.wait(`${row(name)}?.getBoundingClientRect().x > 0`);
    return JSON.parse((await run(`JSON.stringify(${row(name)}.closest("li").firstElementChild.getBoundingClientRect())`)) as string) as DOMRect;
  };
  const swipe = async (name: (typeof NAMES)[number], by: number, down = 0) => {
    const { x, y, height } = await boxOf(name);
    await page.browser.swipe(x + 60, y + height / 2, x + 60 + by, y + height / 2 + down);
  };
  const touch = (type: string, x?: number, y?: number) =>
    page.browser.call("Input.dispatchTouchEvent", { type, touchPoints: x === undefined ? [] : [{ x, y }] });
  const shot = async (name: string) => {
    if (process.env.THEME_SHOTS) await page.browser.screenshot(join(process.env.THEME_SHOTS, `${name}.png`));
  };
  const settled = `!document.querySelector("[data-frame-swipe]")`;
  const undo = `document.querySelector("[data-frame-swipe-foot] button")`;

  before(async () => {
    const theme = join(folder, "theme");
    cpSync(join(root, "extensions/loom-theme"), theme, { recursive: true });
    // A copy of Threads, to try the swipe in its sidebar too.
    const threads = process.env.THREADS_FOLDER ? [process.env.THREADS_FOLDER] : [];
    page = await openPage({ plugins: [theme, ...threads, TEST_MODEL_PROVIDER], as: machineOwner, viewport: PHONE }, context);
    chats = await page.server.host.root(async (ctx) => {
      const things = await ctx.get(Things, {});
      const by = { kind: "person", person: page.as.person } as const;
      const pi = await things.pi({}, ctx);
      const made: Partial<typeof chats> = {};
      for (const name of NAMES) made[name] = (await makeWorkspace(things, SessionWorkspace, { workspace: pi, name, input: {}, by }, ctx)).workspace;
      await makeWorkspace(things, Project, { workspace: pi, name: "shop", input: { folder: tmpdir() }, by } as never, ctx);
      return made as typeof chats;
    }, context);
    await page.open("/-/?app=pi.coding.app");
    await page.browser.wait(`document.querySelector("main[data-narrow]")`);
    await page.browser.swipe(100, 400, 360, 400);
    await page.browser.wait(`document.querySelector("[data-coding-drawer]")`);
    await boxOf("Alpha");
    await new Promise((done) => setTimeout(done, 500));
  });

  after(async () => {
    await page?.close(context);
    rmSync(folder, { recursive: true, force: true });
  });

  it("archives it on a phone, and Undo brings it back", async () => {
    const { x, y, height } = await boxOf("Alpha");
    const middle = y + height / 2;
    await touch("touchStart", x + 60, middle);
    for (let by = 0; by <= 180; by += 20) await touch("touchMove", x + 60 + by, middle);
    await page.browser.wait(`document.querySelector('[data-frame-swipe="armed"] > [data-frame-swipe-under]')`);
    assert.equal(await run(`(({ scrollWidth, clientWidth }) => scrollWidth > clientWidth)(document.querySelector("[data-coding-rail-scroll]"))`), false);
    await shot("swipe-phone");
    await touch("touchEnd");
    await page.browser.wait(`!${row("Alpha")} && ${undo}`);
    assert.equal(await run(`document.querySelector("[data-coding-drawer]") !== null`), true);
    await shot("swipe-undo");
    await run(`${undo}.click()`);
    await page.browser.wait(`${row("Alpha")} && !document.querySelector("[data-frame-swipe-foot]")`);
  });

  it("leaves it after a short swipe, a scroll and a finger taken away", async () => {
    const { x, y, height } = await boxOf("Alpha");
    const middle = y + height / 2;
    await touch("touchStart", x + 60, middle);
    await touch("touchMove", x + 90, middle);
    await touch("touchMove", x + 100, middle);
    await page.browser.wait(`document.querySelector("[data-frame-swipe]")`);
    await new Promise((done) => setTimeout(done, 200));
    await touch("touchEnd");
    await page.browser.wait(settled);
    await swipe("Alpha", 100, 160);
    await touch("touchStart", x + 60, middle);
    for (let by = 20; by <= 200; by += 20) await touch("touchMove", x + 60 + by, middle);
    await touch("touchCancel");
    await page.browser.wait(settled);
    assert.equal(await run(`${row("Alpha")} !== null && !document.querySelector("[data-frame-swipe-foot]")`), true);
  });

  it("to the left still closes the drawer", async () => {
    await swipe("Bravo", -250);
    await page.browser.wait(`!document.querySelector("[data-coding-drawer]")`);
    assert.equal(await run(`${row("Bravo")} !== null`), true);
  });

  it("archives it with two fingers on a trackpad", async () => {
    await page.browser.size(DESKTOP);
    const { x, y, height } = await boxOf("Charlie");
    const wheel = (deltaX: number, deltaY = 0) =>
      page.browser.call("Input.dispatchMouseEvent", { type: "mouseWheel", x: x + 60, y: y + height / 2, deltaX, deltaY });
    await wheel(-10);
    await page.browser.wait(settled);
    await wheel(0, 10);
    for (let step = 0; step < 10; step++) await wheel(-30);
    await new Promise((done) => setTimeout(done, 400));
    assert.equal(await run(`${row("Charlie")} !== null`), true);
    for (let step = 0; step < 10; step++) await wheel(-20);
    await page.browser.wait(`!${row("Charlie")} && ${undo}`);
    await shot("swipe-desktop");
    // Back in its place, and now to the left.
    await run(`${undo}.click()`);
    await boxOf("Charlie");
    await new Promise((done) => setTimeout(done, 200));
    const at = await boxOf("Charlie");
    const left = () => page.browser.call("Input.dispatchMouseEvent", { type: "mouseWheel", x: at.x + 60, y: at.y + at.height / 2, deltaX: 20, deltaY: 0 });
    await left();
    await page.browser.wait(`document.querySelector("[data-frame-swipe-left]")`);
    await page.browser.wait(settled);
    assert.equal(await run(`${row("Charlie")} !== null`), true);
    for (let step = 0; step < 8; step++) await left();
    await shot("swipe-left");
    await page.browser.wait(`!${row("Charlie")} && ${undo}`);
  });

  it("comes back with the undo key, unless something was typed since", async () => {
    const mac = await run(`/Mac/.test(navigator.platform)`);
    const undoKey = async () => {
      for (const type of ["rawKeyDown", "keyUp"])
        await page.browser.call("Input.dispatchKeyEvent", { type, key: "z", code: "KeyZ", windowsVirtualKeyCode: 90, modifiers: mac ? 4 : 2 });
    };
    const archive = async () => {
      const { x, y, height } = await boxOf("Bravo");
      for (let step = 0; step < 10; step++)
        await page.browser.call("Input.dispatchMouseEvent", { type: "mouseWheel", x: x + 60, y: y + height / 2, deltaX: -20, deltaY: 0 });
      await page.browser.wait(`!${row("Bravo")} && ${undo}`);
    };
    const field = `document.querySelector("main [contenteditable='true'], main textarea")`;
    await run(`${field}.focus()`);
    await archive();
    await undoKey();
    await page.browser.wait(`${row("Bravo")} && !${undo}`);
    await new Promise((done) => setTimeout(done, 300));
    await archive();
    await run(`${field}.focus()`);
    await page.browser.call("Input.insertText", { text: "hello" });
    await undoKey();
    await new Promise((done) => setTimeout(done, 400));
    assert.equal(await run(`${row("Bravo")} === null && ${undo} !== null`), true);
  });

  it("leaves an archived chat that was open", async () => {
    await run(`${row("Delta")}.click()`);
    await page.browser.wait(`${row("Delta")}.getAttribute("aria-current") === "page"`);
    const { x, y, height } = await boxOf("Delta");
    for (let step = 0; step < 10; step++)
      await page.browser.call("Input.dispatchMouseEvent", { type: "mouseWheel", x: x + 60, y: y + height / 2, deltaX: -20, deltaY: 0 });
    await page.browser.wait(`!${row("Delta")} && !location.href.includes("${chats.Delta}")`);
  });

  it("breaks none of the page's rules", () => {
    assert.deepEqual(page.server.errors, []);
    assert.deepEqual(page.browser.errors, []);
  });
});
