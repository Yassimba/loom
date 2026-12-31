// The theme's controls in Pi's shared rows, on a real page: a plugin of the test draws each row as any plugin would.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { DESKTOP, owner as machineOwner, type OpenedPage, openPage } from "@earendil-works/pi-roam/v1/testing";
import { copyTheme } from "./copy.ts";

const GALLERY = `
import { defineFacet, plugin, Translations } from "@earendil-works/pi-roam/v1";
import { CheckRow, InputRow, PickRow, RowList, SearchField, SearchIcon, SwitchRow } from "@earendil-works/pi-roam/v1/web";
import { preferenceSection } from "@earendil-works/pi-roam/v1/web/preferences";
import { useState } from "react";

const messages = plugin("test.gallery").messages({ en: { title: "Gallery" } });
const AGENTS = ["Always ask", "Ask for risky commands", "Never ask", "Only read files"].map((label, at) => ({ value: "a" + at, label }));
const SIZES = ["Small", "Medium", "Large"].map((label) => ({ value: label, label }));

function Gallery() {
  const [state, setState] = useState({ on: true, off: false, check: true, size: "Medium", agent: "a1", name: "", query: "theme" });
  const set = (key) => (value) => setState((last) => ({ ...last, [key]: value }));
  return (
    <div data-gallery={JSON.stringify(state)}>
      <SearchField autoFocus={false} clearLabel="Clear" data={{ "data-test": "search" }} onChange={set("query")} placeholder="Search settings" value={state.query} />
      <RowList>
        <SwitchRow checked={state.on} data={{ "data-test": "on" }} description="Shows a message when an agent is done." label="Notifications" onChange={set("on")} />
        <SwitchRow checked={state.off} data={{ "data-test": "off" }} label="Play a sound" onChange={set("off")} />
        <SwitchRow checked data={{ "data-test": "locked" }} label="Managed by your admin" />
        <CheckRow checked={state.check} data={{ "data-test": "check" }} label="Include archived chats" onChange={set("check")} />
        <PickRow data={{ "data-test": "size" }} label="Text size" onPick={set("size")} options={SIZES} value={state.size} />
        <PickRow data={{ "data-test": "agent" }} description="For commands that change something." label="Permissions" onPick={set("agent")} options={AGENTS} value={state.agent} />
        <InputRow data={{ "data-test": "name" }} label="Name" onChange={set("name")} placeholder="Your name" value={state.name} />
      </RowList>
    </div>
  );
}

export default defineFacet((_host, self) => {
  self.contribute(Translations, messages.translations);
  preferenceSection(self, { name: "gallery", title: messages.message("title"), icon: SearchIcon, component: Gallery });
});
`;

const node = Number(process.versions.node.split(".")[0]);

describe("the theme's controls", { skip: node < 26 && "Roam needs Node 26" }, () => {
  // Roam builds no plugin whose folder holds the running Roam, as this repo's node_modules does: test a copy.
  const folder = mkdtempSync(join(tmpdir(), "loom-theme-"));
  let page: OpenedPage;
  const at = (name: string) => `document.querySelector('[data-test="${name}"]')`;
  const run = (expression: string) => page.browser.evaluate(expression);
  const state = async () => JSON.parse((await run("document.querySelector('[data-gallery]').dataset.gallery")) as string);
  const press = async (key: string, code: number) => {
    for (const type of ["keyDown", "keyUp"]) await page.browser.call("Input.dispatchKeyEvent", { type, key, code: key, windowsVirtualKeyCode: code });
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
    const gallery = join(folder, "gallery");
    mkdirSync(gallery);
    writeFileSync(
      join(gallery, "plugin.json"),
      JSON.stringify({ name: "test.gallery", version: "1.0.0", title: "Gallery", description: "Rows.", requires: ["pi.preferences", "pi.things"] }),
    );
    writeFileSync(join(gallery, "web.tsx"), GALLERY);
    page = await openPage({ plugins: [theme, gallery], as: machineOwner, viewport: DESKTOP }, context);
    await page.open("/?modal=pi.chrome.me/gallery");
    await page.browser.wait(at("agent"));
  });

  after(async () => {
    await page?.close(context);
    rmSync(folder, { recursive: true, force: true });
  });

  it("show few options side by side, more in a list, and text in a field", async () => {
    await page.browser.wait(`${at("size")}?.querySelector('[data-pick-option]')`);
    assert.equal(await run(`${at("size")}.querySelector('[aria-pressed="true"]').textContent`), "Medium");
    assert.ok(await run(`${at("agent")}.querySelector('[role="combobox"]') !== null`));
    assert.ok(await run(`${at("name")}.matches("[data-loom-field]")`));
    await shot("rows");
  });

  it("pick, and keep the value when the chosen one is pressed again", async () => {
    for (let press = 0; press < 2; press++) await run(`${at("size")}.querySelector('[data-pick-option="Large"]').click()`);
    assert.equal((await state()).size, "Large");
  });

  it("pick from the list by keyboard", async () => {
    await run(`${at("agent")}.querySelector('[role="combobox"]').focus()`);
    await press("ArrowDown", 40);
    const highlighted = `document.querySelector('[role="option"][data-highlighted]')`;
    await page.browser.wait(highlighted);
    await shot("list");
    // Pi's list starts at the top option or at the chosen one.
    for (let times = 0; times < 4 && !(await run(`${highlighted}?.innerText.includes("Never ask")`)); times++) {
      await press("ArrowDown", 40);
      await new Promise((done) => setTimeout(done, 200));
    }
    await press("Enter", 13);
    await page.browser.wait(`${at("agent")}.querySelector('[role="combobox"]').getAttribute("aria-expanded") === "false"`);
    assert.equal((await state()).agent, "a2");
  });

  it("type, and clear the search with Escape while the settings stay open", async () => {
    await run(`${at("name")}.focus()`);
    await page.browser.call("Input.insertText", { text: "Yassin" });
    await run(`${at("search")}.focus()`);
    await press("Escape", 27);
    const { name, query } = await state();
    assert.deepEqual({ name, query }, { name: "Yassin", query: "" });
  });

  it("break none of the page's rules", () => {
    assert.deepEqual(page.server.errors, []);
    assert.deepEqual(page.browser.errors, []);
  });
});
