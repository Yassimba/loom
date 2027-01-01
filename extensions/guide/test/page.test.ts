import assert from "node:assert/strict";
import { cpSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, before, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { MyPreferences } from "@earendil-works/pi-roam/v1/preferences";
import { Things } from "@earendil-works/pi-roam/v1/server";
import { callAnswer, DESKTOP, type OpenedPage, openPage, owner, TEST_MODEL_PROVIDER, testModelProvider } from "@earendil-works/pi-roam/v1/testing";
import { DRAW_TOOL } from "../../genui/own.ts";
import { temporaryHome } from "../../loom/test/home.ts";
import { Progress } from "../contract.ts";
import { NEWS } from "../src/features.ts";

const root = resolve(import.meta.dirname, "../../..");
const node = Number(process.versions.node.split(".")[0]);
const QUESTION = 'root = Col([Title("When do you work best?"), Row([Button("Morning"), Button("Evening")])])';
const PLUGINS = ["guide", "genui", "annotate-anything", "loom", "projections"].map((name) => `extensions/${name}`);
const COPIED = ["CHANGELOG.md", "agents", "prompts", "hosts", "skills/explain-simply", "skills/i-have-adhd", "extensions/whiteboard/use-dark.ts", ...PLUGINS];
/** The news about the plugins in this test. Add a plugin above if the news is about none of them. */
const SHOWN = NEWS.filter(({ plugin }) => PLUGINS.includes(`extensions/${plugin === "cite" ? "annotate-anything" : plugin}`));
const TITLE = SHOWN[0]?.title ?? assert.fail("PLUGINS has no plugin that is in the news");
const STRIP = "[data-guide-strip]";

const piOf = ({ server }: OpenedPage) => server.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);

describe("the guide", { skip: node < 26 && "Roam's session workers need Node 26" }, () => {
  // Test a copy, because Pi Roam can't build a plugin from a folder that holds Pi Roam itself, here in node_modules.
  const loom = mkdtempSync(join(tmpdir(), "guide-page-"));
  const { remove } = temporaryHome();
  let page: OpenedPage;
  const says = (selector: string, text: string) =>
    page.browser.wait(`[...document.querySelectorAll(${JSON.stringify(selector)})].some((it) => it.textContent.includes(${JSON.stringify(text)}))`);
  const press = async (inside: string, name: string) => {
    await says(`${inside} button, ${inside} a`, name);
    await page.browser.evaluate(
      `[...document.querySelectorAll(${JSON.stringify(`${inside} button, ${inside} a`)})].find((it) => it.textContent.includes(${JSON.stringify(name)})).click()`,
    );
  };

  before(async () => {
    for (const path of COPIED) cpSync(join(root, path), join(loom, path), { recursive: true });
    writeFileSync(join(loom, "package.json"), JSON.stringify({ type: "module", chord: { plugins: PLUGINS } }));
    page = await openPage({ plugins: [loom, TEST_MODEL_PROVIDER], as: owner, viewport: DESKTOP }, context);
    cpSync(join(root, "skills/explain-simply"), join(page.server.home, ".config/pi/skills/explain-simply"), { recursive: true });
    const { person, name } = page.as;
    const script = [callAnswer(DRAW_TOOL, { card: QUESTION }), "Pick one."];
    await testModelProvider(page.server, { workspace: await piOf(page), by: { kind: "person", person, name }, script }, context);
  });
  after(async () => {
    await page?.close(context);
    remove();
    rmSync(loom, { recursive: true, force: true });
  });

  it("takes someone new from the hint to a step that ticks itself off", async () => {
    const { browser, server } = page;
    await page.open("/?app=pi.coding.app");
    await says(STRIP, "New to Loom?");
    await press(STRIP, "Show me");
    await browser.wait(`document.querySelector('[data-guide-try="card"]')`);
    await browser.click('[data-guide-try="card"]');
    await says("[data-composer-field]", "Help me plan my week.");
    await says(STRIP, "Your message is ready.");

    await browser.click("[data-composer-field] [contenteditable]");
    await browser.enter();
    await says(STRIP, "Pi is about to ask");
    await press("[data-genui-card]", "Morning");
    await says(STRIP, "It worked. 1 of 3 done");
    await press(STRIP, "Next: annotate anything");
    await says(STRIP, "press Annotate");

    await browser.wait(`document.querySelector("[data-transcript-answer]")?.textContent.includes("Pick one.")`);
    await browser.evaluate(`getSelection().selectAllChildren(document.querySelector("[data-transcript-answer]"))`);
    await browser.click("[data-annotate]");
    await browser.wait(`document.querySelector("[data-annotate-panel] [contenteditable]")`);
    await browser.type("[data-annotate-panel] [contenteditable]", "Shorter, please.");
    await browser.click("[data-annotate-save]");
    await browser.wait(`document.querySelector("[data-composer-field] [data-annotate-chip]")`);
    await browser.click("[data-composer-field] [contenteditable]");
    await browser.enter();
    await says(STRIP, "It worked. 2 of 3 done");
    await press(STRIP, "Next: pick a job from a list");
    await says(STRIP, "Type /explain");

    await browser.type("[data-composer-field] [contenteditable]", "/explain");
    await browser.wait(`document.querySelector('[data-suggestion="explain-simply"]')`);
    await browser.enter();
    await browser.wait(`document.querySelector('[data-composer-field] [data-mention-type="pi.prompt.skill"]')`);
    await browser.type("[data-composer-field] [contenteditable]", " how Wi-Fi works");
    await browser.enter();
    await says(STRIP, "You tried them all.");
    await press(STRIP, "See what else you can do");
    await says("h1", "You know the basics");
    await press("body", "Get better answers");
    await says("h4", "Get more than text");
    await press("body", "What’s new");
    await says("h2", TITLE);
    await says("h2", "Version 3.0.0");
    assert.deepEqual(server.errors, []);
    assert.deepEqual(browser.errors, []);
  });

  it("says once that something is new", async () => {
    const { browser, server, as } = page;
    // The open guide would mark the news as seen at once.
    await page.open("/?app=pi.coding.app");
    await browser.wait(`document.querySelector("[data-composer-field]")`);
    const me = await server.client(as, context);
    await me.root(
      async (ctx) => (await ctx.get(MyPreferences, { key: Progress.name })).set({ version: Progress.version, value: { done: [], seen: [] } }, ctx),
      context,
    );
    await says(STRIP, `New in Loom: ${TITLE.charAt(0).toLowerCase()}${TITLE.slice(1)}.`);
    await says("a", `${SHOWN.length} new`);
    await press(STRIP, "See what’s new");
    await says("h2", TITLE);
    await browser.wait(`![...document.querySelectorAll("a")].some((it) => /\\d new$/.test(it.textContent))`);
  });
});
