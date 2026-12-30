import assert from "node:assert/strict";
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context, Workspace, withTicks } from "@earendil-works/pi-roam/v1";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { DESKTOP, openPage, owner, PHONE, TEST_MODEL_PROVIDER } from "@earendil-works/pi-roam/v1/testing";

const node = Number(process.versions.node.split(".")[0]);
const BUTTON = "[data-frame-back]";
const PAGES = { plugins: "/?app=pi.chrome.plugins", home: "/", settings: "/-/~settings?app=pi.coding.app" };

for (const [name, viewport] of Object.entries({ desktop: DESKTOP, phone: PHONE }))
  it(`goes back to the last chat in one click, on a ${name}`, { skip: node < 26 && "Roam needs Node 26" }, async (t) => {
    // Roam builds no plugin whose folder holds the running Roam, as this repo's node_modules does: test a copy.
    const folder = mkdtempSync(join(tmpdir(), "loom-back-"));
    const theme = join(folder, "theme");
    cpSync(resolve(import.meta.dirname, ".."), theme, { recursive: true });
    const page = await openPage({ plugins: [theme, TEST_MODEL_PROVIDER], as: owner, viewport, colorScheme: "dark" }, context);
    t.after(async () => {
      await page.close(context);
      rmSync(folder, { recursive: true, force: true });
    });
    const { browser, server } = page;
    const label = (text: string) => browser.wait(`document.querySelector("${BUTTON}")?.ariaLabel === ${JSON.stringify(text)}`);

    await page.open(PAGES.plugins);
    await label("Back to your chats");
    await browser.click(BUTTON);
    await browser.wait(`document.querySelector("[data-coding-app]") && !document.querySelector("${BUTTON}")`);

    const chat = await server.host.root(async (ctx) => {
      const things = await ctx.get(Things, {});
      const by = { kind: "person", person: page.as.person } as const;
      return (await makeWorkspace(things, SessionWorkspace, { workspace: await things.pi({}, ctx), name: "Launch", input: {}, by }, ctx)).workspace;
    }, context);
    await page.open(`/at/w/${chat}?app=pi.coding.app`);
    await browser.wait(`sessionStorage.getItem("yassimba.loom-theme.last-chat")?.includes("${chat}")`);
    for (const [where, address] of Object.entries(PAGES)) {
      await page.open(address);
      await label("Back to Launch");
      if (process.env.THEME_SHOTS) await browser.screenshot(join(process.env.THEME_SHOTS, `back-${name}-${where}.png`));
      await browser.click(BUTTON);
      await browser.wait(`location.pathname.includes("${chat}") && document.querySelector("[data-composer-footer]") && !document.querySelector("${BUTTON}")`);
    }

    await server.host.root(async (ctx) => {
      const pi = await ctx.get(Workspace, { workspace: await (await ctx.get(Things, {})).pi({}, ctx) });
      await withTicks(pi, "move")?.removeWorkspace({ workspace: chat }, ctx);
    }, context);
    await page.open(PAGES.plugins);
    await label("Back to your chats");
    assert.deepEqual([server.errors, browser.errors], [[], []]);
  });
