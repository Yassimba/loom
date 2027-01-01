import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, before, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, sessionOf } from "@earendil-works/pi-roam/v1";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { DESKTOP, ids, type OpenedPage, openPage, owner, PHONE, TEST_MODEL_PROVIDER, testModelProvider } from "@earendil-works/pi-roam/v1/testing";
import { temporaryHome } from "../../loom/test/home.ts";
import { say } from "../../person-tags/test/people.ts";

const root = resolve(import.meta.dirname, "../../..");
const node = Number(process.versions.node.split(".")[0]);
const LONG = Array.from({ length: 40 }, (_, at) => `Line ${at}. ${"The boat leaves when the board says so. ".repeat(4)}`).join("\n\n");
const CHAT = `document.querySelector("[data-transcript-scroller]")`;
const top = (line: number) =>
  `Math.round([...${CHAT}.querySelectorAll("p")].find((it) => it.textContent.startsWith("Line ${line}."))?.getBoundingClientRect().top - ${CHAT}.getBoundingClientRect().top)`;
const FIELD = `document.querySelector("[data-composer-field] [contenteditable]")`;

for (const theme of [[], ["loom-theme"]])
  describe(["panes", ...theme].join(" with "), { skip: node < 26 && "Roam's session workers need Node 26" }, () => {
    const loom = mkdtempSync(join(tmpdir(), "split-zoom-"));
    let removeHome: () => void;
    let page: OpenedPage;
    before(async () => {
      removeHome = temporaryHome().remove;
      const importedByTheme = ["beads", "whiteboard"];
      const paths = ["hosts", ...["split-and-zoom-anything", "loom-theme", ...importedByTheme].map((name) => `extensions/${name}`)];
      const { dependencies } = JSON.parse(readFileSync(join(root, "extensions/loom-theme/package.json"), "utf8"));
      const packages = ["@use-gesture", ...Object.keys(dependencies)].map((name) => `node_modules/${name}`);
      for (const path of [...paths, ...packages]) cpSync(join(root, path), join(loom, path), { recursive: true });
      writeFileSync(
        join(loom, "package.json"),
        JSON.stringify({
          type: "module",
          workspaces: ["extensions/*"],
          chord: { plugins: ["split-and-zoom-anything", ...theme].map((name) => `extensions/${name}`) },
        }),
      );
      page = await openPage({ plugins: [loom, TEST_MODEL_PROVIDER], as: owner, viewport: DESKTOP }, context);
      const { server, as } = page;
      const session = await server.host.root(async (ctx) => {
        const things = await ctx.get(Things, {});
        const pi = await things.pi({}, ctx);
        const by = { kind: "person", person: as.person } as const;
        const provider = await testModelProvider(server, { workspace: pi, by, script: [LONG] }, context);
        const input = { model: { provider, model: ids.model("faux-1"), thinking: "off" as const } };
        return sessionOf((await makeWorkspace(things, SessionWorkspace, { workspace: pi, name: "Launch", input, by }, ctx)).workspace);
      }, context);
      await say(server, session, as, "agent", ["Tell me"]);
      await page.open(`/at/w/${session}?app=pi.coding.app`);
      await page.browser.wait(`${CHAT}?.textContent.includes("Line 39.")`);
      assert.deepEqual(server.errors, []);
    });
    after(async () => {
      await page?.close(context);
      rmSync(loom, { recursive: true, force: true });
      removeHome();
    });
    const press = async (key: string, code: string, windowsVirtualKeyCode: number, modifiers = 0) => {
      const text = key.length === 1 && modifiers === 0 ? { text: key } : {};
      await page.browser.call("Input.dispatchKeyEvent", { type: "keyDown", key, code, windowsVirtualKeyCode, modifiers, ...text });
      await page.browser.call("Input.dispatchKeyEvent", { type: "keyUp", key, code, windowsVirtualKeyCode, modifiers });
    };
    const pane = async (...key: [string, string, number, number?]) => {
      await press(";", "Semicolon", 186, process.platform === "darwin" ? 4 : 2);
      await press(...key);
    };
    const see = <T>(expression: string) => page.browser.evaluate<T>(expression);
    const GROUPS = `document.querySelectorAll("[data-pane-group]").length`;
    const CARET = `document.activeElement === ${FIELD}`;
    const STILL = `document.getAnimations().every((it) => it.playState !== "running" || it.effect.getTiming().iterations === Infinity)`;
    const button = (name: string) => `[data-pane-group][data-focused] [data-pane-buttons] ${name}`;
    const choose = async (name: string) => {
      const item = `[...document.querySelectorAll('[role="menuitem"]')].find((it) => it.textContent.trim() === "${name}")`;
      await page.browser.wait(item);
      await see(`${item}.click()`);
    };
    const recordChatHeights = () =>
      see(`void (window.heights = [], function next() {
      const half = document.querySelector('[data-pane-body][data-pane="transcript"]')?.closest("[data-share]");
      heights.push(half ? half.offsetHeight : -1);
      if (heights.length < 40) requestAnimationFrame(next);
    }())`);
    const recordedHeights = async () => {
      await page.browser.wait("heights.length === 40");
      return see<number[]>("heights");
    };
    const scrollToLine = async (line: number) => {
      await see(
        `void (window.scrolled = false, ${CHAT}.addEventListener("scrollend", () => { scrolled = true; }, { once: true }), ${CHAT}.scrollTop += ${top(line)})`,
      );
      await page.browser.wait("scrolled");
      assert.ok(Math.abs(await see<number>(top(line))) < 3);
    };
    const stays = async (line: number) => {
      await page.browser.wait(STILL);
      await new Promise((done) => setTimeout(done, 400));
      const at = await see<number>(top(line));
      assert.ok(Math.abs(at) < 30, `line ${line} moved to ${at}`);
    };

    it("does not type a second key that does nothing", async () => {
      await page.browser.type("[data-composer-field] [contenteditable]", "hello");
      await pane("]", "BracketRight", 221);
      assert.equal(await see(`${FIELD}.textContent`), "hello");
      await press("!", "Digit1", 49);
      assert.equal(await see(`${FIELD}.textContent`), "hello!");
    });

    it("splits a pane with one tab into the view that you pick, and keeps your line", async () => {
      const { browser } = page;
      await scrollToLine(20);
      await pane("-", "Minus", 189);
      await browser.wait(`document.querySelector('[role="menu"]')?.getBoundingClientRect().left > innerWidth / 2`);
      await choose("Files");
      await browser.wait(`${GROUPS} === 2`);
      await stays(20);
      const box = (at: string) =>
        see<{ top: number; bottom: number }>(`document.querySelector('[data-pane-body][data-pane="${at}"]').getBoundingClientRect().toJSON()`);
      assert.ok((await box("side:pi.files.pane")).top >= (await box("transcript")).bottom);
    });

    it("zooms any pane and back, and keeps your line", async () => {
      const { browser } = page;
      const sidebar = `document.querySelector("[data-coding-sidebar]").checkVisibility()`;
      assert.equal(await see(CARET), true);
      await browser.click('[data-pane-tab="side:pi.files.pane"] [role="tab"]');
      await see(`document.querySelector('[data-pane-group]:not([data-focused]) [data-pane-buttons] > :last-child').click()`);
      await browser.wait(`document.querySelector("[data-pane-group][data-zoomed] [data-transcript-scroller]")`);
      await stays(20);
      assert.equal(await see(sidebar), false);
      await browser.wait(`document.querySelector('${button('[aria-label="Leave zoom (1 behind)"]')}')`);
      await browser.click(button('[aria-pressed="true"]'));
      await browser.wait(`!document.querySelector("[data-zoomed]")`);
      await stays(20);
      assert.equal(await see(sidebar), true);
    });

    it("puts the caret in the message when a key leads to the chat", async () => {
      const { browser } = page;
      await browser.click('[data-pane-tab="side:pi.files.pane"] [role="tab"]');
      await pane("ArrowUp", "ArrowUp", 38);
      await browser.wait(CARET);
    });

    it("keeps your line and caret when a pane closes", async () => {
      const { browser } = page;
      await scrollToLine(12);
      await recordChatHeights();
      await see(`document.querySelector('[data-pane-close="side:pi.files.pane"]').click()`);
      await browser.wait(`${GROUPS} === 1`);
      await stays(12);
      const frames = await recordedHeights();
      const growing = frames.filter((height) => height > 0);
      // A jump has two heights. A slow computer draws only a few between them.
      assert.ok(new Set(growing).size > 2, `the chat grows: ${growing}`);
      assert.deepEqual(
        growing,
        growing.toSorted((a, b) => a - b),
      );
      await browser.wait(CARET);
    });

    it("moves the shown tab to the new half", async () => {
      const { browser } = page;
      await pane("\\", "Backslash", 220);
      await choose("Files");
      await browser.wait(`${GROUPS} === 2`);
      await browser.wait(STILL);
      await browser.click("[data-pane-group][data-focused] [data-coding-add]");
      await choose("Terminals");
      await browser.wait(`document.querySelectorAll("[data-pane-group][data-focused] [data-pane-tab]").length === 2`);
      await browser.click(button('[data-split="below"]'));
      await browser.wait(`${GROUPS} === 3`);
      await browser.wait(STILL);
    });

    it("opens another chat from the split menu", async () => {
      const { browser } = page;
      await browser.click('[data-pane-tab="transcript"] [role="tab"]');
      await browser.click(button('[data-split="below"]'));
      await choose("Chat");
      await browser.wait(`${GROUPS} === 4 && document.querySelector('[data-pane-group][data-focused] [data-pane-tab*="split-chat.chat-below"]')`);
      assert.deepEqual(browser.errors, []);
    });

    it("hides the bars on a phone while you read down", async () => {
      const { browser } = page;
      await browser.size(PHONE);
      await browser.reload();
      await browser.wait(`${CHAT}?.textContent.includes("Line 39.")`);
      if (!(await see(`document.querySelector('[data-coding-chip="transcript"]').hasAttribute("data-active")`)))
        await browser.click('[data-coding-chip="transcript"] button');
      const shown = (what: string) => see(`document.querySelector('${what}').checkVisibility()`);
      await browser.swipe(180, 200, 180, 600);
      await browser.swipe(180, 200, 180, 600);
      await browser.swipe(180, 200, 180, 600);
      await new Promise((done) => setTimeout(done, 500));
      assert.equal(await shown("[data-title-bar]"), true);
      const middle = (what: string) => see<number>(`(({ top, bottom }) => (top + bottom) / 2)(document.querySelector('${what}').getBoundingClientRect())`);
      assert.ok(Math.abs((await middle("[data-coding-strip]")) - (await middle("[data-account]"))) < 2, "the tabs are in the top row");
      await browser.swipe(180, 500, 180, 400);
      await new Promise((done) => setTimeout(done, 600));
      await browser.wait(`document.querySelector("[data-reading]") !== null`);
      for (const bar of ["[data-title-bar]", "[data-coding-strip]", "[data-main-foot]"]) assert.equal(await shown(bar), false, bar);
      await browser.swipe(180, 400, 180, 460);
      await browser.wait(`document.querySelector("[data-reading]") === null`);
      await browser.swipe(180, 500, 180, 400);
      await browser.wait(`document.querySelector("[data-reading]") !== null`);
      await see(`document.querySelector('[data-coding-chip*="files"] button').click()`);
      await browser.wait(`document.querySelector("[data-reading]") === null`);
      assert.deepEqual(browser.errors, []);
    });
  });
