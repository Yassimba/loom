import assert from "node:assert/strict";
import { cpSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, before, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, sessionOf, Workspace, withTicks } from "@earendil-works/pi-roam/v1";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { DESKTOP, type OpenedPage, openPage, owner, TEST_MODEL_PROVIDER } from "@earendil-works/pi-roam/v1/testing";

const BUTTON = "[data-back-to-chat]";
const node = Number(process.versions.node.split(".")[0]);

describe("Back to chat", { skip: node < 26 && "Roam's session workers need Node 26" }, () => {
  // Roam builds no plugin whose folder holds the running Roam, as this repo's node_modules does: test a copy.
  const plugin = mkdtempSync(join(tmpdir(), "back-to-chat-"));
  let page: OpenedPage;

  before(async () => {
    cpSync(resolve(import.meta.dirname, ".."), plugin, { recursive: true, filter: (path) => !path.includes("node_modules") });
    page = await openPage({ plugins: [plugin, TEST_MODEL_PROVIDER], as: owner, viewport: DESKTOP }, context);
  });
  after(async () => {
    await page?.close(context);
    rmSync(plugin, { recursive: true, force: true });
  });

  const click = (selector: string) => page.browser.call("Runtime.evaluate", { expression: `document.querySelector(${JSON.stringify(selector)}).click()` });
  const shot = async (name: string) => {
    if (!process.env.SHOTS) return;
    const { data } = (await page.browser.call("Page.captureScreenshot", {})) as { data: string };
    writeFileSync(join(process.env.SHOTS, `${name}.png`), Buffer.from(data, "base64"));
  };

  const makeChat = (name: string) =>
    page.server.host.root(async (ctx) => {
      const things = await ctx.get(Things, {});
      const by = { kind: "person", person: page.as.person } as const;
      return sessionOf((await makeWorkspace(things, SessionWorkspace, { workspace: await things.pi({}, ctx), name, input: {}, by }, ctx)).workspace);
    }, context);

  it("goes to the overview, then to the last chat from every page without chats", async () => {
    const { browser, server } = page;
    const session = await makeChat("Launch");
    await page.open("/?app=pi.chrome.plugins");
    await browser.wait(`document.querySelector('${BUTTON}')`);
    await click(BUTTON);
    await browser.wait(`document.querySelector('[data-coding-app]') && !document.querySelector('${BUTTON}')`);

    await page.open(`/at/w/${session}?app=pi.coding.app`);
    await browser.wait(`sessionStorage.getItem("yassimba.back-to-chat.last")?.includes("${session}")`);
    await shot("chat");
    for (const [name, address] of [
      ["plugins", "/?app=pi.chrome.plugins"],
      ["home", "/"],
      ["settings", "/-/~settings?app=pi.coding.app"],
    ] as const) {
      await page.open(address);
      await browser.wait(`document.querySelector('${BUTTON}')?.title === "Launch"`);
      await shot(name);
      await click(BUTTON);
      await browser.wait(
        `location.pathname.includes("${session}") && document.querySelector('[data-composer-footer]') && !document.querySelector('${BUTTON}')`,
      );
    }
    await click("[data-coding-pi-settings]");
    await browser.wait(`document.querySelector('${BUTTON}')?.title === "Launch"`);
    await click(BUTTON);
    await browser.wait(`location.pathname.includes("${session}") && !document.querySelector('${BUTTON}')`);
    assert.deepEqual(server.errors, []);
    assert.deepEqual(browser.errors, []);
  });

  it("goes to the overview once the last chat is deleted", async () => {
    const { browser, server } = page;
    const session = await makeChat("Short");
    await page.open(`/at/w/${session}?app=pi.coding.app`);
    await browser.wait(`sessionStorage.getItem("yassimba.back-to-chat.last")?.includes("${session}")`);
    await server.host.root(async (ctx) => {
      const pi = await ctx.get(Workspace, { workspace: await (await ctx.get(Things, {})).pi({}, ctx) });
      await withTicks(pi, "move")?.removeWorkspace({ workspace: session }, ctx);
    }, context);
    await page.open("/?app=pi.chrome.plugins");
    await browser.wait(`document.querySelector('${BUTTON}')?.getAttribute("href") === "/?app=pi.coding.app"`);
  });
});
