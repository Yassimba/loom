// Pi's keys of two steps on a board that has the focus, with Ctrl+Space as the first step.
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, sessionOf } from "@earendil-works/pi-roam/v1";
import { makeThing, makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { type OpenedPage, openPage, owner } from "@earendil-works/pi-roam/v1/testing";
import { type BoardId, BoardKind } from "../contract.ts";
import { type Element, shown } from "../src/elements.ts";
import { BoardStore } from "../store.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const CTRL = 2;
const node = Number(process.versions.node.split(".")[0]);
const ZOOMED = `document.querySelector("[data-pane-group][data-zoomed] [data-whiteboard]") !== null`;

describe("keys of two steps", { skip: node < 26 && "Roam's session workers need Node 26" }, () => {
  let page: OpenedPage;
  let board: BoardId;
  const press = async (key: string, code: string, keyCode: number, modifiers = 0) => {
    for (const type of ["rawKeyDown", "keyUp"])
      await page.browser.call("Input.dispatchKeyEvent", { type, key, code, windowsVirtualKeyCode: keyCode, modifiers });
  };
  const zoom = async () => {
    await press(" ", "Space", 32, CTRL);
    await page.browser.wait(`document.querySelector("[data-key-pending]")`);
    await press("z", "KeyZ", 90);
  };

  before(async () => {
    page = await openPage({ plugins: [ROOT], as: owner, viewport: { width: 1400, height: 850, phone: false }, ownServer: "its own keys" }, context);
    await writeFile(join(page.server.dataDir, "keybindings.json"), JSON.stringify({ "pi.layout.zoom": { add: ["ctrl+space z"] } }));
    const [session, made] = await page.server.host.root(async (ctx) => {
      const things = await ctx.get(Things, {});
      const by = { kind: "person", person: page.as.person } as const;
      const workspace = await things.pi({}, ctx);
      const session = sessionOf((await makeWorkspace(things, SessionWorkspace, { workspace, name: "Launch", input: {}, by }, ctx)).workspace);
      return [session, (await makeThing(things, BoardKind, { workspace: session, name: "Plan", input: {}, by }, ctx)).thing] as const;
    }, context);
    board = made;
    await page.open(`/at/w/${session}/-/~thing/${board}?app=pi.coding.app`);
    await page.browser.wait(`document.querySelector("[data-whiteboard] canvas.interactive") && document.querySelector('[role=toolbar] [aria-label="Select"]')`);
  });
  after(() => page?.close(context));

  it("zooms the board's pane, and back", async () => {
    await page.browser.click('[role=toolbar] [aria-label="Select"]');
    await zoom();
    await page.browser.wait(ZOOMED);
    await zoom();
    await page.browser.wait(`!(${ZOOMED})`);
  });

  it("does so while someone types in a note, which keeps the letter out of it", async () => {
    await page.browser.click('[role=toolbar] [aria-label="Sticky note"]');
    const { x, y } = await page.browser.evaluate<{ x: number; y: number }>(`document.querySelector("[data-whiteboard]").getBoundingClientRect().toJSON()`);
    for (const type of ["mousePressed", "mouseReleased"])
      await page.browser.call("Input.dispatchMouseEvent", { type, x: x + 250, y: y + 400, button: "left", clickCount: 1 });
    await page.browser.wait(`document.activeElement?.tagName === "TEXTAREA"`);
    await page.browser.call("Input.insertText", { text: "Hi" });
    await zoom();
    await page.browser.wait(ZOOMED);
    await press("Escape", "Escape", 27);
    await new Promise((next) => setTimeout(next, 500));
    const { items } = await page.server.host.root(async (ctx) => (await ctx.get(BoardStore, {})).elements.ofBoard.page({ board }, 10, ctx), context);
    assert.deepEqual(
      shown(items.map(({ data }) => JSON.parse(data) as Element)).map(({ text }) => text),
      ["Hi"],
    );
  });

  it("does the same with the button at the top right", async () => {
    const named = (name: string) => `document.querySelector('[data-whiteboard] [aria-label="${name}"]')`;
    // A real press, which also gives the pane the focus.
    const click = async (element: string) => {
      await page.browser.wait(element);
      const box = await page.browser.evaluate<{ x: number; y: number; width: number; height: number }>(`${element}.getBoundingClientRect().toJSON()`);
      for (const type of ["mousePressed", "mouseReleased"])
        await page.browser.call("Input.dispatchMouseEvent", { type, x: box.x + box.width / 2, y: box.y + box.height / 2, button: "left", clickCount: 1 });
    };
    await click(named("Exit full screen"));
    await page.browser.wait(`!(${ZOOMED})`);
    if (process.env.SHOTS) await page.browser.screenshot(join(process.env.SHOTS, "full-screen-off.png"));
    await click(`document.querySelector("[data-composer-field]")`);
    await page.browser.wait(`document.querySelector("[data-pane-group][data-focused] [data-composer-field]")`);
    await click(named("Full screen"));
    await page.browser.wait(`${ZOOMED} && ${named("Exit full screen")}`);
    await new Promise((next) => setTimeout(next, 500));
    if (process.env.SHOTS) await page.browser.screenshot(join(process.env.SHOTS, "full-screen-on.png"));
  });

  it("shows no errors", () => assert.deepEqual([page.browser.errors, page.server.errors], [[], []]));
});
