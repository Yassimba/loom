// The look on a phone, on a real page: Pi draws other parts there than on a desktop, which the theme must find too.
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { openPage, owner, PHONE, TEST_MODEL_PROVIDER } from "@earendil-works/pi-roam/v1/testing";
import { needsHelp } from "../edge-swipe.ts";

it("leaves the browser its Back gesture, and Pi the swipes it follows itself", () => {
  assert.deepEqual(
    [0, 19, 20, 47, 48].map((x) => needsHelp(x, true)),
    [false, false, true, true, false],
  );
  assert.equal(needsHelp(0, false), true);
});

const node = Number(process.versions.node.split(".")[0]);

it("has its look on a phone", { skip: node < 26 && "Roam needs Node 26" }, async (t) => {
  // Roam builds no plugin whose folder holds the running Roam, as this repo's node_modules does: test a copy.
  const folder = mkdtempSync(join(tmpdir(), "loom-phone-"));
  const theme = join(folder, "theme");
  cpSync(resolve(import.meta.dirname, ".."), theme, { recursive: true });
  const page = await openPage({ plugins: [theme, TEST_MODEL_PROVIDER], as: owner, viewport: PHONE, colorScheme: "dark" }, context);
  t.after(async () => {
    await page.close(context);
    rmSync(folder, { recursive: true, force: true });
  });
  const { browser, server } = page;
  const [pi, session] = await server.host.root(async (ctx) => {
    const things = await ctx.get(Things, {});
    const workspace = await things.pi({}, ctx);
    const by = { kind: "person", person: page.as.person } as const;
    return [workspace, (await makeWorkspace(things, SessionWorkspace, { workspace, name: "Alpha", input: {}, by }, ctx)).workspace];
  }, context);
  await page.open(`/w/${pi}/${session}`);
  const strip = `document.querySelector("[data-coding-strip]")`;

  // The chat alone has no tabs; a view beside it brings them back.
  await browser.wait(`document.querySelector("[data-frame-panel-toggle]") && ${strip}?.offsetHeight === 0`);
  await browser.click("[data-frame-panel-toggle]");
  await browser.wait(`${strip}.offsetHeight > 0 && ${strip}.querySelectorAll("[data-coding-chip]").length === 2`);

  // The phone's bar is the page's colour, also after a change of scheme.
  const bar = `document.querySelector("meta[name=theme-color]").content`;
  const canvas = "getComputedStyle(document.documentElement).backgroundColor";
  assert.equal(await browser.evaluate(bar), await browser.evaluate(canvas));
  const dark = await browser.evaluate(bar);
  await browser.colorScheme("light");
  await browser.wait(`${bar} === ${canvas} && ${bar} !== ${JSON.stringify(dark)}`);

  // Home is in the sidebar.
  await browser.click("[data-coding-rail-open]");
  await browser.wait(`document.querySelector("[data-coding-pi-mark]")?.getBoundingClientRect().width > 0`);

  // It opens with a swipe from near the edge, but not with one that is cancelled or goes down.
  const drawer = `document.querySelector("[data-coding-drawer]")`;
  const settle = () => new Promise((done) => setTimeout(done, 600));
  await settle();
  await browser.swipe(300, 700, 30, 700);
  await browser.wait(`${drawer} === null`);
  await settle();
  await browser.swipe(30, 300, 40, 600);
  const touch = (type: string, x?: number) => browser.call("Input.dispatchTouchEvent", { type, touchPoints: x === undefined ? [] : [{ x, y: 300 }] });
  await touch("touchStart", 30);
  for (let x = 40; x <= 200; x += 20) await touch("touchMove", x);
  await browser.wait(`${drawer}?.getBoundingClientRect().right > 60`);
  await touch("touchCancel");
  await settle();
  assert.equal(await browser.evaluate(`${drawer} === null`), true);
  await browser.swipe(30, 300, 280, 300);
  await browser.wait(`${drawer} !== null`);
  await settle();
  await browser.swipe(300, 700, 30, 700);
  await browser.wait(`${drawer} === null`);
  await settle();

  // The best match of an @ list is the lowest, next to the thumb, below its group's heading.
  await browser.click(`[data-coding-chip="transcript"] button`);
  await browser.type("[data-composer-field] [contenteditable]", "@");
  await browser.wait(`document.querySelectorAll("[data-suggestions] [role=option]").length > 1`);
  const [best, next, heading, field] = JSON.parse(
    (await browser.evaluate(
      `JSON.stringify([...[...document.querySelectorAll("[data-suggestions] [role=option]")].slice(0, 2), document.querySelector("[data-suggestions] [role=group] > [aria-hidden]"), document.querySelector("[data-composer-field]")].map((each) => each.getBoundingClientRect().top))`,
    )) as string,
  );
  assert.ok(heading < next && next < best && best < field, JSON.stringify({ heading, next, best, field }));

  // With the keyboard open, the invite line makes room for the chat. It is back after typing.
  const invite = `document.querySelector("[data-coding-here-share]").offsetHeight`;
  assert.notEqual(await browser.evaluate(invite), 0);
  await browser.call("Emulation.setDeviceMetricsOverride", { width: 390, height: 450, deviceScaleFactor: 1, mobile: true });
  await browser.wait(`${invite} === 0`);
  await browser.evaluate("document.activeElement.blur()");
  await browser.wait(`${invite} > 0`);

  // On its side, the page keeps out from under the notch and the buttons stay easy to tap.
  await browser.call("Emulation.setDeviceMetricsOverride", { width: 844, height: 390, deviceScaleFactor: 1, mobile: true });
  await browser.call("Emulation.setSafeAreaInsetsOverride", { insets: { left: 59, right: 59, bottom: 21 } });
  await browser.wait(`document.querySelector("[data-coding-sidebar]")?.getBoundingClientRect().left === 59`);
  await browser.wait(`document.querySelector("header[data-top-bar]").getBoundingClientRect().right <= 844 - 59`);
  assert.equal(await browser.evaluate(`getComputedStyle(document.querySelector("[data-composer] [data-icon-button]"), "::after").height`), "44px");
});
