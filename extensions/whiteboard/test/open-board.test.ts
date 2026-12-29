// The ways to a whiteboard, in a real browser.
import assert from "node:assert/strict";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, type SessionId, sessionOf } from "@earendil-works/pi-roam/v1";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { type OpenedPage, openPage, owner } from "@earendil-works/pi-roam/v1/testing";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const mac = process.platform === "darwin";
const node = Number(process.versions.node.split(".")[0]);
const BUTTON = `[data-title-bar-item] button`;
const BOARD = `[...document.querySelectorAll("[data-whiteboard]")].find((one) => one.getClientRects().length)`;

describe("opening a whiteboard", { skip: node < 26 && "Roam's session workers need Node 26" }, () => {
  let page: OpenedPage;
  let session: SessionId;
  let first: string | null;
  const shot = (name: string) => (process.env.SHOTS ? page.browser.screenshot(join(process.env.SHOTS, `${name}.png`)) : undefined);
  const shown = () => page.browser.evaluate<string | null>(`${BOARD}?.dataset.whiteboard ?? null`);
  const press = async (key: string, code: number, modifiers: number) => {
    for (const type of ["rawKeyDown", "keyUp"])
      await page.browser.call("Input.dispatchKeyEvent", { type, key, code: `Key${key.toUpperCase()}`, windowsVirtualKeyCode: code, modifiers });
  };

  const list = async () => {
    await page.browser.evaluate(
      `[...document.querySelectorAll("[data-coding-rail-actions] button")].find((one) => one.textContent.trim() === "Whiteboards").click()`,
    );
    await page.browser.wait(`document.querySelector('[data-whiteboard-row="${first}"]')`);
  };

  before(async () => {
    page = await openPage({ plugins: [ROOT], as: owner, viewport: { width: 1400, height: 850, phone: false } }, context);
    session = await page.server.host.root(async (ctx) => {
      const things = await ctx.get(Things, {});
      const by = { kind: "person", person: page.as.person } as const;
      const workspace = await things.pi({}, ctx);
      return sessionOf((await makeWorkspace(things, SessionWorkspace, { workspace, name: "Launch", input: {}, by }, ctx)).workspace);
    }, context);
    await page.open(`/at/w/${session}?app=pi.coding.app`);
    await page.browser.wait(`[...document.querySelectorAll('${BUTTON}')].some((one) => one.textContent.trim() === "Whiteboard")`);
  });
  after(() => page?.close(context));

  it("opens the session's board with one press, and closes it with the next", async () => {
    const { browser } = page;
    const click = () => browser.evaluate(`[...document.querySelectorAll('${BUTTON}')].find((one) => one.textContent.trim() === "Whiteboard").click()`);
    await shot("open-button");
    await click();
    await browser.wait(`${BOARD}?.querySelector("canvas.interactive")`);
    first = await shown();
    await shot("open-opened");
    await click();
    await browser.wait(`!${BOARD}`);
    await click();
    await browser.wait(BOARD);
    assert.equal(await shown(), first, "the same board, not another one");
  });

  it("does so with the key too, also while the board has the focus", async () => {
    const { browser } = page;
    await browser.wait(`${BOARD}?.querySelector("canvas.interactive")`);
    await browser.click('[role=toolbar] [aria-label="Select"]');
    const keys = (mac ? 4 : 2) | 8;
    await press("b", 66, keys);
    await browser.wait(`!${BOARD}`);
    await press("b", 66, keys);
    await browser.wait(BOARD);
    assert.equal(await shown(), first);
  });

  it("lists the board in the sidebar, and opens it from there", async () => {
    const { browser } = page;
    await browser.wait(`${BOARD}?.querySelector("canvas.interactive")`);
    await press("b", 66, (mac ? 4 : 2) | 8);
    await browser.wait(`!${BOARD}`);
    await list();
    await browser.click(`[data-whiteboard-row="${first}"] a`);
    await browser.wait(`!document.querySelector("[data-whiteboards]")`);
    await browser.wait(BOARD);
    assert.equal(await shown(), first);
    // With its chat beside it.
    await browser.wait(`document.querySelector("[data-composer-footer]")`);
    await shot("open-sidebar");
  });

  it("makes a new board with a chat of its own from the sidebar", async () => {
    const { browser } = page;
    await list();
    await shot("open-list");
    await browser.evaluate(`[...document.querySelectorAll("[data-whiteboards] button")].find((one) => one.textContent.trim() === "New whiteboard").click()`);
    await browser.wait(`${BOARD} && ${BOARD}.dataset.whiteboard !== "${first}"`);
    await browser.wait(`document.querySelector("[data-composer-footer]")`);
    await new Promise((next) => setTimeout(next, 800));
    await shot("open-new");
  });

  it("is found in the command menu by what people call it", async () => {
    const { browser } = page;
    for (const typed of ["whiteboard", "miro", "sticky"]) {
      await press("k", 75, mac ? 4 : 2);
      await browser.wait(`document.querySelector('[role="dialog"] input')`);
      await browser.type('[role="dialog"] input', typed);
      await browser.wait(`document.querySelector('[role="dialog"]').textContent.includes("Open whiteboard")`);
      if (typed === "miro") await shot("open-menu");
      await browser.call("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
      await browser.wait(`!document.querySelector('[role="dialog"] input')`);
    }
  });

  it("shows no errors", () => assert.deepEqual([page.browser.errors, page.server.errors], [[], []]));
});
