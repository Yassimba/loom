// InNeR's orb in Pi's working mark, in a chat whose agent works: in its running line and in its row in the sidebar.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { callAnswer, DESKTOP, ids, openPage, owner, TEST_MODEL_PROVIDER, testModelProvider } from "@earendil-works/pi-roam/v1/testing";
import { copyTheme } from "./copy.ts";

const node = Number(process.versions.node.split(".")[0]);

it("turns the orb while the agent works", { skip: node < 26 && "Roam needs Node 26" }, async (t) => {
  const folder = mkdtempSync(join(tmpdir(), "loom-orb-"));
  const page = await openPage({ plugins: [copyTheme(folder), TEST_MODEL_PROVIDER], as: owner, viewport: DESKTOP, colorScheme: "light" }, context);
  t.after(async () => {
    await page.close(context);
    rmSync(folder, { recursive: true, force: true });
  });
  const { browser, server } = page;
  const path = await server.host.root(async (ctx) => {
    const things = await ctx.get(Things, {});
    const workspace = await things.pi({}, ctx);
    const script = [callAnswer("bash", { command: "sleep 60" }), "Done."];
    const provider = await testModelProvider(server, { workspace, by: page.as, script }, context);
    const by = { kind: "person", person: page.as.person } as const;
    const input = { model: { provider, model: ids.model("faux-1"), thinking: "off" } } as const;
    return `/w/${workspace}/${(await makeWorkspace(things, SessionWorkspace, { workspace, name: "Alpha", input, by }, ctx)).workspace}`;
  }, context);
  await page.open(path);
  await browser.wait(`document.querySelector("[data-composer-field] [contenteditable]")`);
  await browser.type("[data-composer-field] [contenteditable]", "Solve it");
  await browser.click("[data-composer-send]");

  const line = "[data-transcript-working] [data-loom-orb]";
  const row = `[data-session-mark="working"] [data-loom-orb]`;
  // Pi can draw its mark anew at any moment, so find the orb and read it in one step.
  const pixels = async (orb: string) => {
    await browser.wait(`(() => {
      const orb = document.querySelector(${JSON.stringify(orb)});
      const isDrawn = orb?.getContext("2d").getImageData(0, 0, 20, 20).data.some((each) => each > 0);
      return isDrawn && (window.orbPixels = orb.toDataURL());
    })()`);
    return browser.evaluate("window.orbPixels");
  };
  for (const orb of [line, row].map((selector) => `document.querySelector(${JSON.stringify(selector)})?.toDataURL()`)) {
    await browser.wait(`window.orbBefore = ${orb}`);
    await browser.wait(`(${orb} ?? window.orbBefore) !== window.orbBefore`);
  }
  assert.equal(await browser.evaluate(`getComputedStyle(document.querySelector("[data-transcript-working] > span")).backgroundImage`), "none");

  // The orb stays in Pi's mark: at the start of the line and level with its words, and in the sidebar above Settings.
  const spot = async (selector: string) => {
    await browser.wait(`window.orbBox = document.querySelector(${JSON.stringify(selector)})?.getBoundingClientRect().toJSON()`);
    const { x, y, width, height } = (await browser.evaluate("window.orbBox")) as DOMRect;
    return { left: x, middle: x + width / 2, level: y + height / 2, size: [width, height] };
  };
  const [orb, words, start, inRow] = [await spot(line), await spot("[data-transcript-working] + *"), await spot("[data-transcript-activity]"), await spot(row)];
  assert.deepEqual(
    [orb.size, inRow.size],
    [
      [16, 16],
      [16, 16],
    ],
  );
  assert.deepEqual([orb.left, orb.level], [start.left, words.level]);
  const icons = await browser.evaluate(
    `[...document.querySelectorAll("aside svg, nav svg")].map((icon) => icon.getBoundingClientRect()).map(({ x, width }) => x + width / 2)`,
  );
  assert.equal(inRow.middle, Math.max(...(icons as number[])));

  // It is as sharp as the screen, also on another one.
  for (const deviceScaleFactor of [3, 2]) {
    await browser.call("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, mobile: true, deviceScaleFactor });
    await browser.wait(`document.querySelector(${JSON.stringify(line)})?.width === ${16 * deviceScaleFactor}`);
    if (process.env.THEME_SHOTS) await browser.screenshot(join(process.env.THEME_SHOTS, `orb-phone-${deviceScaleFactor}.png`));
  }
  await browser.call("Emulation.setDeviceMetricsOverride", { ...DESKTOP, mobile: false, deviceScaleFactor: 2 });
  await browser.wait(`document.querySelector(${JSON.stringify(row)})`);

  if (process.env.THEME_SHOTS)
    for (const scheme of ["light", "dark"] as const) {
      await browser.colorScheme(scheme);
      await new Promise((done) => setTimeout(done, 400)); // Colours fade over.
      await browser.screenshot(join(process.env.THEME_SHOTS, `orb-${scheme}.png`));
    }

  // With reduced motion a mark that starts holds one still frame.
  await browser.call("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
  await page.open(path);
  await browser.wait(`document.querySelector(${JSON.stringify(line)})`);
  await new Promise((done) => setTimeout(done, 200));
  const still = await pixels(line);
  await new Promise((done) => setTimeout(done, 200));
  assert.equal(await pixels(line), still);

  await browser.click("[data-composer-stop]");
  await browser.wait(`document.querySelector("[data-loom-orb]") === null`);
  assert.deepEqual(browser.errors, []);
});
