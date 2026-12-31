// The model picker on a real page: a test plugin draws it with models that look like a person's own, and a session has it
// under its message field.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { DESKTOP, ids, type OpenedPage, openPage, owner, PHONE, TEST_MODEL_PROVIDER, testModelProvider } from "@earendil-works/pi-roam/v1/testing";
import { copyTheme } from "./copy.ts";

const DEMO = `
import { defineFacet, plugin, Translations } from "@earendil-works/pi-roam/v1";
import { SearchIcon } from "@earendil-works/pi-roam/v1/web";
import { preferenceSection } from "@earendil-works/pi-roam/v1/web/preferences";
import { ModelPicker } from "@earendil-works/pi-roam/v1/web/providers";
import { useState } from "react";

const messages = plugin("test.demo").messages({ en: { title: "Demo" } });
const REASONING = ["low", "medium", "high", "xhigh", "max"];
const info = (name, thinkingLevels = REASONING) => ({ model: name.toLowerCase().replaceAll(" ", "-"), name, reasoning: thinkingLevels.length > 0, thinkingLevels, contextWindow: 200000, cost: {} });
const CLAUDE = ["Fable 5", "Fable 5.2", "Opus 5", "Opus 5.6", "Sonnet 5", "Sonnet 5.6"].map((name) => info("Claude " + name));
const MODELS = [
  { provider: "p-3", name: "OpenAI", providerName: "OpenAI", models: [info("GPT-4o", []), ...["GPT-5.1", "GPT-5.2", "GPT-6 Sol", "GPT-6.3 Astra"].map((name) => info(name))] },
  { provider: "p-2", name: "Anthropic", providerName: "Anthropic", models: CLAUDE },
  { provider: "p-1", name: "Anthropic", providerName: "Anthropic", models: CLAUDE },
];

function Demo() {
  const [value, setValue] = useState({ provider: "p-1", model: "claude-opus-5.6", thinking: "high" });
  return (
    <div data-demo={JSON.stringify(value)} style={{ display: "flex", marginBlockStart: 340 }}>
      <ModelPicker models={MODELS} onChange={setValue} value={value} variant="ghost" />
    </div>
  );
}

export default defineFacet((_host, self) => {
  self.contribute(Translations, messages.translations);
  preferenceSection(self, { name: "demo", title: messages.message("title"), icon: SearchIcon, component: Demo });
});
`;

const node = Number(process.versions.node.split(".")[0]);
const OPUS = "p-1/claude-opus-5.6";
const PANEL = `document.querySelector("[data-loom-model-panel]:not([data-ending-style])")`;

describe("the model picker", { skip: node < 26 && "Roam needs Node 26" }, () => {
  // Roam builds no plugin whose folder holds the running Roam, as this repo's node_modules does: test a copy.
  const folder = mkdtempSync(join(tmpdir(), "loom-models-"));
  let page: OpenedPage;
  const run = (expression: string) => page.browser.evaluate(expression);
  const see = (expression: string) => page.browser.wait(expression);
  const press = async (key: string, code: number) => {
    for (const type of ["keyDown", "keyUp"]) await page.browser.call("Input.dispatchKeyEvent", { type, key, code: key, windowsVirtualKeyCode: code });
  };
  const type = (text: string) => page.browser.call("Input.insertText", { text });
  const value = async () => JSON.parse((await run("document.querySelector('[data-demo]').dataset.demo")) as string);
  const shown = async () =>
    JSON.parse((await run(`JSON.stringify([...document.querySelectorAll("[data-loom-model]")].map((row) => row.dataset.loomModel))`)) as string);
  const open = async () => {
    await see(`!document.querySelector("[data-loom-model-panel]")`);
    await page.browser.click("[data-demo] [data-loom-models]");
    await see(`${PANEL}?.contains(document.activeElement)`);
  };
  const shot = async (name: string) => {
    if (!process.env.THEME_SHOTS) return;
    for (const scheme of ["light", "dark"] as const) {
      await page.browser.colorScheme(scheme);
      await new Promise((done) => setTimeout(done, 400)); // Colours fade over.
      await page.browser.screenshot(join(process.env.THEME_SHOTS, `${name}-${scheme}.png`));
    }
  };

  before(async () => {
    const theme = copyTheme(folder);
    const demo = join(folder, "demo");
    mkdirSync(demo);
    const manifest = { name: "test.demo", version: "1.0.0", title: "Demo", description: "A picker.", requires: ["pi.preferences", "pi.providers"] };
    writeFileSync(join(demo, "plugin.json"), JSON.stringify(manifest));
    writeFileSync(join(demo, "web.tsx"), DEMO);
    page = await openPage({ plugins: [theme, demo, TEST_MODEL_PROVIDER], as: owner, viewport: DESKTOP }, context);
    await page.open("/?modal=pi.chrome.me/demo");
    await see(`document.querySelector("[data-demo] [data-loom-models]")`);
  });

  after(async () => {
    await page?.close(context);
    rmSync(folder, { recursive: true, force: true });
  });

  it("opens on the account in use while nothing is starred", async () => {
    await open();
    assert.equal(await run(`${PANEL}.querySelector('[data-loom-models-tab="p-1"]').getAttribute("aria-pressed")`), "true");
    assert.equal((await shown()).length, 6);
    await shot("models-account");
  });

  it("keeps starred models of every account in Favorites", async () => {
    for (const [tab, key] of [
      ["p-1", OPUS],
      ["p-1", "p-1/claude-sonnet-5.6"],
      ["p-2", "p-2/claude-opus-5.6"],
      ["p-3", "p-3/gpt-4o"],
    ]) {
      await run(`document.querySelector('[data-loom-models-tab="${tab}"]').click()`);
      await see(`document.querySelector('[data-loom-star="${key}"]')`);
      await run(`document.querySelector('[data-loom-star="${key}"]').click()`);
      await see(`document.querySelector('[data-loom-star="${key}"]').getAttribute("aria-pressed") === "true"`);
    }
    await run(`document.querySelector('[data-loom-models-tab="favorites"]').click()`);
    await see(`document.querySelectorAll("[data-loom-model]").length === 4`);
    assert.deepEqual(await shown(), [OPUS, "p-1/claude-sonnet-5.6", "p-2/claude-opus-5.6", "p-3/gpt-4o"]);
    assert.match((await run(`document.querySelector('[data-loom-model="p-2/claude-opus-5.6"]').innerText`)) as string, /Anthropic \(2\)/);
    await shot("models-favorites");
  });

  it("remembers the thinking level of each model", async () => {
    await page.browser.click('[data-loom-model="p-1/claude-sonnet-5.6"]');
    await see(`document.querySelector("[data-demo]").dataset.demo.includes("sonnet")`);
    assert.equal((await value()).thinking, "medium");
    await page.browser.click('[data-loom-level="low"]');
    await see(`!${PANEL}`);
    assert.equal((await value()).thinking, "low");
    await open();
    await page.browser.click(`[data-loom-model="${OPUS}"]`);
    await see(`document.querySelector("[data-demo]").dataset.demo.includes("opus")`);
    assert.equal((await value()).thinking, "high");
    await page.browser.click('[data-loom-model="p-1/claude-sonnet-5.6"]');
    await see(`document.querySelector("[data-demo]").dataset.demo.includes("sonnet")`);
    assert.equal((await value()).thinking, "low");
  });

  it("closes at once for a model without thinking", async () => {
    await page.browser.click('[data-loom-model="p-3/gpt-4o"]');
    await see(`!${PANEL}`);
    assert.equal((await value()).model, "gpt-4o");
  });

  it("works by keyboard: search, pick, set the level and close", async () => {
    await open();
    await type("opus 5.6");
    await see(`document.querySelectorAll("[data-loom-model]").length === 2`);
    await press("ArrowDown", 40);
    await press("Enter", 13);
    await see(`document.querySelector("[data-demo]").dataset.demo.includes("p-2")`);
    assert.equal((await value()).model, "claude-opus-5.6");
    assert.equal(await run("document.activeElement.value"), "opus 5.6");
    await press("ArrowRight", 39);
    await see(`document.activeElement.dataset.loomLevel === "medium"`);
    await press("ArrowDown", 40);
    await run("document.activeElement.click()");
    await see(`!${PANEL}`);
    assert.equal((await value()).thinking, "high");
    await see(`document.activeElement.matches("[data-loom-models]")`);
    await open();
    await type("zzz");
    await see(`${PANEL}.innerText.includes("No models found")`);
    await press("Escape", 27);
    await see(`!${PANEL}`);
    assert.equal((await value()).model, "claude-opus-5.6");
    assert.ok(await run("document.querySelector('[data-demo]') !== null"), "Escape leaves the settings open");
  });

  it("keeps stars and levels after a reload", async () => {
    await page.open("/?modal=pi.chrome.me/demo");
    await see(`document.querySelector("[data-demo] [data-loom-models]")`);
    await open();
    await see(`document.querySelectorAll("[data-loom-model]").length === 4`);
    await page.browser.click('[data-loom-model="p-1/claude-sonnet-5.6"]');
    await see(`document.querySelector("[data-demo]").dataset.demo.includes("sonnet")`);
    assert.equal((await value()).thinking, "low");
    await press("Escape", 27);
  });

  it("sits under a session's message field, and gives the focus back to the text", async () => {
    const session = await page.server.host.root(async (ctx) => {
      const things = await ctx.get(Things, {});
      const workspace = await things.pi({}, ctx);
      const by = { kind: "person", person: page.as.person } as const;
      const provider = await testModelProvider(page.server, { workspace, by: page.as }, context);
      await testModelProvider(page.server, { workspace, by: page.as }, context);
      const input = { model: { provider, model: ids.model("faux-1"), thinking: "off" } } as const;
      return (await makeWorkspace(things, SessionWorkspace, { workspace, name: "Alpha", input, by }, ctx)).workspace;
    }, context);
    await page.open(`/at/w/${session}?app=pi.coding.app`);
    const trigger = "[data-composer-footer] [data-loom-models]";
    await see(`document.querySelector("${trigger}")?.innerText.includes("faux-1")`);
    await page.browser.click(trigger);
    await see(`document.querySelectorAll("[data-loom-model]").length === 2`);
    await shot("models-session");
    await page.browser.click('[data-loom-model$="/faux-thinking"]');
    await see(`document.querySelector("${trigger}").ariaLabel.includes("Medium")`);
    assert.equal(
      await run(`document.querySelector("${trigger} [data-loom-bars]").querySelectorAll("[data-filled]").length`),
      await run(`+document.querySelector("${trigger} [data-loom-bars]").dataset.loomBars`),
    );
    await press("Escape", 27);
    await see(`document.activeElement.closest("[data-composer]") !== null && !${PANEL}`);
    // The test provider's logo is a letter. A real one is a picture, which moved the model up.
    const offset = await run(`(() => {
      const middle = (at) => { const { top, bottom } = document.querySelector(at).getBoundingClientRect(); return (top + bottom) / 2; };
      document.querySelector("${trigger}").firstElementChild.outerHTML = '<svg width="16" height="16"></svg>';
      return Math.abs(middle("${trigger}") - middle("[data-composer-footer] [data-composer-figures]"));
    })()`);
    assert.ok((offset as number) < 1, `the model stands ${offset}px off the figures`);
  });

  describe("on a phone", () => {
    const sheet = `document.querySelector("[data-loom-model-sheet]:not([data-ending-style])")`;
    const gone = `!document.querySelector("[data-loom-model-sheet]")`;
    const trigger = "[data-demo] [data-loom-models]";
    const openSheet = async () => {
      await see(gone);
      await page.browser.click(trigger);
      await see(`${sheet}?.contains(document.activeElement)`);
      await page.browser.settled("[data-loom-model-sheet]");
    };

    it("opens a sheet with the favorites, and one tap picks and closes", async () => {
      await page.browser.size(PHONE);
      await page.open("/?modal=pi.chrome.me/demo");
      await see(`document.querySelector("${trigger}")`);
      assert.equal(await run(`document.querySelector("${trigger}").innerText`), "Opus 5.6");
      assert.match((await run(`document.querySelector("${trigger}").ariaLabel`)) as string, /Claude Opus 5.6, Anthropic \(1\), High$/);
      await openSheet();
      assert.deepEqual(await shown(), [OPUS, "p-1/claude-sonnet-5.6", "p-2/claude-opus-5.6", "p-3/gpt-4o"]);
      const box = await page.browser.box("[data-loom-model-sheet]");
      assert.ok(box.x === 0 && box.width === PHONE.width && Math.abs(box.y + box.height - PHONE.height) < 1, JSON.stringify(box));
      const small = await run(`[...${sheet}.querySelectorAll("button")].filter((each) => each.offsetHeight < 44).length`);
      assert.equal(small, 0, "every button is at least 44px high");
      await shot("models-phone");
      await page.browser.click('[data-loom-model="p-1/claude-sonnet-5.6"]');
      await see(gone);
      assert.equal((await value()).thinking, "low");
      await openSheet();
      await page.browser.click('[data-loom-level="max"]');
      await see(gone);
      assert.equal((await value()).thinking, "max");
    });

    it("has every model one step further, with search and stars", async () => {
      await openSheet();
      await page.browser.click("[data-loom-all]");
      await see(`document.querySelectorAll("[data-loom-model]").length === 17`);
      assert.equal(await run("document.activeElement.tagName"), "DIV", "the keyboard stays away");
      await page.browser.settled("[data-loom-model-sheet]");
      await shot("models-phone-all");
      await page.browser.click("[data-loom-model-sheet] input");
      await type("astra");
      await see(`document.querySelectorAll("[data-loom-model]").length === 1`);
      await page.browser.click('[data-loom-star="p-3/gpt-6.3-astra"]');
      await page.browser.click("[data-loom-back]");
      await see(`document.querySelectorAll("[data-loom-model]").length === 5`);
    });

    it("closes with a swipe down, with Back and with a tap beside it", async () => {
      const box = await page.browser.box("[data-loom-model-sheet]");
      await page.browser.swipe(195, box.y + 10, 195, box.y + 330);
      await see(gone);
      await openSheet();
      await page.browser.back();
      await see(gone);
      assert.ok(await run(`document.querySelector("${trigger}") !== null`), "Back closes only the sheet");
      await openSheet();
      await page.browser.call("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: 195, y: 40 }] });
      await page.browser.call("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      await see(gone);
      assert.ok(await run(`document.querySelector("${trigger}") !== null`));
    });

    it("opens and closes also when Safari has lost the page's history", async () => {
      await run(`void Object.defineProperty(Navigation.prototype, "currentEntry", { configurable: true, get: () => null })`);
      await openSheet();
      await page.browser.click(`[data-loom-model="${OPUS}"]`);
      await see(gone);
    });
  });

  it("breaks none of the page's rules", () => {
    assert.deepEqual(page.server.errors, []);
    assert.deepEqual(page.browser.errors, []);
  });
});
