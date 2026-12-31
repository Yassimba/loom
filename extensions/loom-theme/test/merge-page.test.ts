// Dragging the line between a chat and the view beside it, on a real page: far to one side merges the two.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { DESKTOP, openPage, owner, TEST_MODEL_PROVIDER } from "@earendil-works/pi-roam/v1/testing";
import { copyTheme } from "./copy.ts";

const node = Number(process.versions.node.split(".")[0]);
const DIVIDER = `document.querySelector('[data-pane-divider][data-direction="row"]')`;

it("merges two areas when the line is dragged far to one side, unless Escape ends the drag", { skip: node < 26 && "Roam needs Node 26" }, async (t) => {
  // Roam builds no plugin whose folder holds the running Roam, as this repo's node_modules does: test a copy.
  const folder = mkdtempSync(join(tmpdir(), "loom-merge-"));
  const page = await openPage({ plugins: [copyTheme(folder), TEST_MODEL_PROVIDER], as: owner, viewport: DESKTOP }, context);
  t.after(async () => {
    await page.close(context);
    rmSync(folder, { recursive: true, force: true });
  });
  const { browser, server } = page;
  const chat = await server.host.root(async (ctx) => {
    const things = await ctx.get(Things, {});
    const by = { kind: "person", person: page.as.person } as const;
    return (await makeWorkspace(things, SessionWorkspace, { workspace: await things.pi({}, ctx), name: "Merge", input: {}, by }, ctx)).workspace;
  }, context);
  await page.open(`/at/w/${chat}?app=pi.coding.app`);
  await browser.wait(`document.querySelector("[data-composer-footer]")`);
  await browser.evaluate(`document.querySelector("[data-frame-panel-toggle]").click()`);
  await browser.wait(DIVIDER);
  await new Promise((done) => setTimeout(done, 500));

  const mouse = (type: string, x: number, y: number) =>
    browser.call("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1 });
  const marks = () => browser.evaluate(`[...document.querySelectorAll("[data-frame-merge]")].map((cell) => cell.getAttribute("data-frame-merge")).join()`);
  /** Presses the line and moves it `by` px. Gives where the pointer is. */
  const drag = async (by: number) => {
    const box = JSON.parse((await browser.evaluate(`JSON.stringify(${DIVIDER}.getBoundingClientRect())`)) as string) as DOMRect;
    const [x, y] = [box.x + box.width / 2, box.y + 200];
    await mouse("mousePressed", x, y);
    for (let step = 1; step <= 10; step++) await mouse("mouseMoved", x + (by * step) / 10, y);
    return [x + by, y] as const;
  };

  const near = await drag(-40);
  assert.equal(await marks(), "");
  await mouse("mouseReleased", ...near);

  const far = await drag(900);
  assert.equal(await marks(), "stays,goes");
  for (const type of ["rawKeyDown", "keyUp"]) await browser.call("Input.dispatchKeyEvent", { type, key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  await mouse("mouseReleased", ...far);
  await new Promise((done) => setTimeout(done, 300));
  assert.equal(await browser.evaluate(`${DIVIDER} !== null`), true);
  assert.equal(await marks(), "");

  await mouse("mouseReleased", ...(await drag(900)));
  await browser.wait(`!${DIVIDER} && document.querySelector("[data-composer-footer]")`);
  assert.equal(await marks(), "");
  assert.deepEqual([server.errors, browser.errors], [[], []]);
});
