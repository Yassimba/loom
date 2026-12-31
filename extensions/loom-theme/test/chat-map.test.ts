import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, before, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, sessionOf } from "@earendil-works/pi-roam/v1";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { DESKTOP, ids, type OpenedPage, openPage, owner, TEST_MODEL_PROVIDER, testModelProvider } from "@earendil-works/pi-roam/v1/testing";
import { say } from "../../person-tags/test/people.ts";

const root = resolve(import.meta.dirname, "../../..");
const node = Number(process.versions.node.split(".")[0]);
const LONG = "A line of the answer.\n\n".repeat(30);
const PULL = "https://github.com/yassimba/loom/pull/12";

describe("the chat map", { skip: node < 26 && "Roam's session workers need Node 26" }, () => {
  // Test a copy, because Pi Roam can't build a plugin from a folder that holds Pi Roam itself, here in node_modules.
  const loom = mkdtempSync(join(tmpdir(), "chat-map-"));
  let page: OpenedPage;

  before(async () => {
    const { dependencies } = JSON.parse(readFileSync(join(root, "extensions/loom-theme/package.json"), "utf8"));
    const packages = ["@use-gesture", ...Object.keys(dependencies)].map((name) => `node_modules/${name}`);
    // The theme uses code of Beads and Whiteboard.
    const plugins = ["loom-theme", "beads", "whiteboard"].map((name) => `extensions/${name}`);
    for (const path of ["package.json", "hosts", ...plugins, ...packages]) cpSync(join(root, path), join(loom, path), { recursive: true });
    writeFileSync(join(loom, "package.json"), JSON.stringify({ type: "module", workspaces: ["extensions/*"], chord: { plugins: ["extensions/loom-theme"] } }));
    page = await openPage({ plugins: [loom, TEST_MODEL_PROVIDER], as: owner, viewport: DESKTOP }, context);
    const { server, as } = page;
    const session = await server.host.root(async (ctx) => {
      const things = await ctx.get(Things, {});
      const pi = await things.pi({}, ctx);
      const by = { kind: "person", person: as.person } as const;
      const script = [`${LONG.repeat(10)}See [the pull request](${PULL}).`, `${LONG}Still [open](${PULL}).`, LONG];
      const provider = await testModelProvider(server, { workspace: pi, by, script }, context);
      const input = { model: { provider, model: ids.model("faux-1"), thinking: "off" as const } };
      return sessionOf((await makeWorkspace(things, SessionWorkspace, { workspace: pi, name: "Launch", input, by }, ctx)).workspace);
    }, context);
    for (const text of ["The first question", "The second question", "The third question"]) await say(server, session, as, "agent", [text]);
    await page.open(`/at/w/${session}?app=pi.coding.app`);
  });
  after(async () => {
    await page?.close(context);
    rmSync(loom, { recursive: true, force: true });
  });

  it("marks your messages and each pull request once, and goes to them", async () => {
    const { browser } = page;
    const visible = (text: string) => `(() => {
      const row = [...document.querySelectorAll('[data-transcript-user="own"]')].find((it) => it.textContent.includes("${text}"));
      const top = row?.getBoundingClientRect().top;
      return top > 0 && top < innerHeight / 2;
    })()`;
    await browser.wait(`document.querySelectorAll('[data-chat-map] [data-kind="you"]').length === 3`);
    await browser.wait(`document.querySelectorAll('[data-chat-map] [data-kind="pull"]').length === 1`);
    await browser.wait(`document.querySelector("[data-chat-map] button").style.top !== ""`);
    // As far down the strip as down the chat: the first answer is ten times as long as the last.
    const far = await browser.evaluate<{ strip: number; chat: number }[]>(`(() => {
      const strip = document.querySelector("[data-chat-map]").getBoundingClientRect();
      const chat = document.querySelector("[data-transcript-scroller]").firstElementChild.getBoundingClientRect();
      const part = (it, all) => { const box = it.getBoundingClientRect(); return ((box.top + box.bottom) / 2 - all.top) / all.height; };
      const rows = [...document.querySelectorAll('[data-transcript-user="own"]')];
      return [...document.querySelectorAll('[data-chat-map] [data-kind="you"]')].map((it, at) => ({ strip: part(it, strip), chat: part(rows[at], chat) }));
    })()`);
    for (const { strip, chat } of far) assert.ok(Math.abs(strip - chat) < 0.03, JSON.stringify(far));
    await browser.click('[data-chat-map] [aria-label="The second question"]');
    await browser.wait(visible("The second question"));
    await browser.click('[data-chat-map] [aria-label="The first question"]');
    await browser.wait(visible("The first question"));
    await browser.click('[data-chat-map] [aria-label="#12"]');
    await browser.wait(`(() => {
      const { top } = document.querySelector('[data-transcript-answer] a[href="${PULL}"]').getBoundingClientRect();
      return top > 0 && top < innerHeight / 2;
    })()`);
    assert.deepEqual(browser.errors, []);
    if (process.env.PI_ROAM_SHOTS) await browser.screenshot(join(process.env.PI_ROAM_SHOTS, "chat-map.png"));
  });

  it("scrolls the chat as you drag it", async () => {
    const { browser } = page;
    const { x, y, height } = await browser.box("[data-chat-map]");
    await browser.drag("[data-chat-map] > span", x + 10, y + height);
    const left = `(() => { const it = document.querySelector("[data-transcript-scroller]"); return it.scrollHeight - it.clientHeight - it.scrollTop; })()`;
    await browser.wait(`${left} < 2`);
    await browser.drag("[data-chat-map] > span", x + 10, y);
    await browser.wait(`document.querySelector("[data-transcript-scroller]").scrollTop < 2`);
    // In a long chat, the marks leave hardly any line to press.
    await browser.drag('[data-chat-map] [aria-label="The second question"]', x + 10, y + height);
    await browser.wait(`${left} < 2`);
  });

  it("follows a chat that counts from its end, as in Safari before 27", async () => {
    const { browser } = page;
    const source = `const was = CSS.supports.bind(CSS); CSS.supports = (...of) => !String(of[0]).includes("overflow-anchor") && was(...of);`;
    await browser.call("Page.addScriptToEvaluateOnNewDocument", { source });
    await browser.call("Page.reload");
    await browser.wait(`document.querySelector("[data-transcript-scroller][data-reversed]") && document.querySelector("[data-chat-map]")`);
    const strip = `document.querySelector("[data-chat-map]").getBoundingClientRect()`;
    const view = `document.querySelector("[data-chat-map] > span").getBoundingClientRect()`;
    const { x, y } = await browser.box("[data-chat-map]");
    await browser.wait(`${strip}.bottom - ${view}.bottom < 2`);
    await browser.drag("[data-chat-map] > span", x + 10, y);
    await browser.wait(`${view}.top - ${strip}.top < 2`);
    await browser.wait(`document.querySelector('[data-transcript-user="own"]').getBoundingClientRect().top > 0`);
  });
});
