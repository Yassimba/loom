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

const CASES = {
  "a desktop": { viewport: DESKTOP, through: false },
  "a phone": { viewport: PHONE, through: false },
  // There, Pi's links start with the address of Radius, which is not the page's own.
  "a desktop through Radius": { viewport: DESKTOP, through: true },
  "a phone through Radius": { viewport: PHONE, through: true },
};

for (const [name, { viewport, through }] of Object.entries(CASES))
  it(`goes back to the last chat in one click, on ${name}`, { skip: node < 26 && "Roam needs Node 26" }, async (t) => {
    // Roam builds no plugin whose folder holds the running Roam, as this repo's node_modules does: test a copy.
    const folder = mkdtempSync(join(tmpdir(), "loom-back-"));
    const theme = join(folder, "theme");
    const radius = join(folder, "radius-host");
    cpSync(resolve(import.meta.dirname, ".."), theme, { recursive: true, filter: (path) => !path.includes("radius-host") });
    cpSync(resolve(import.meta.dirname, "radius-host"), radius, { recursive: true });
    const page = await openPage({ plugins: [theme, ...(through ? [radius] : []), TEST_MODEL_PROVIDER], as: owner, viewport, colorScheme: "dark" }, context);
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
      if (process.env.THEME_SHOTS) await browser.screenshot(join(process.env.THEME_SHOTS, `back-${name.replaceAll(" ", "-")}-${where}.png`));
      await browser.click(BUTTON);
      await browser.wait(`location.pathname.includes("${chat}") && document.querySelector("[data-composer-footer]") && !document.querySelector("${BUTTON}")`);
      // Without loading the page again, the way back and the sidebar's button take turns in Radius's bar.
      await browser.evaluate("history.back()");
      await label("Back to Launch");
      await browser.evaluate("history.forward()");
      await browser.wait(`document.querySelector("[data-composer-footer]") && !document.querySelector("${BUTTON}")`);
      if (through && viewport === PHONE) await browser.wait(`document.querySelector("header[data-shared-phone-bar] > :first-child > button")`);
    }

    await server.host.root(async (ctx) => {
      const pi = await ctx.get(Workspace, { workspace: await (await ctx.get(Things, {})).pi({}, ctx) });
      await withTicks(pi, "move")?.removeWorkspace({ workspace: chat }, ctx);
    }, context);
    await page.open(PAGES.plugins);
    await label("Back to your chats");
    assert.deepEqual([server.errors, browser.errors], [[], []]);
  });
