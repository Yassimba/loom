// Opening the phone's sidebar without reaching for the top corner, also in Safari, which has a Back gesture where thumbs start.
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { ids, openPage, owner, PHONE, TEST_MODEL_PROVIDER, testModelProvider } from "@earendil-works/pi-roam/v1/testing";

const node = Number(process.versions.node.split(".")[0]);

for (const through of [false, true])
  it(`opens the phone's sidebar from the bottom and from the edge${through ? ", through Radius" : ""}`, {
    skip: node < 26 && "Roam needs Node 26",
  }, async (t) => {
    // Roam builds no plugin whose folder holds the running Roam, as this repo's node_modules does: test a copy.
    const folder = mkdtempSync(join(tmpdir(), "loom-foot-"));
    const theme = join(folder, "theme");
    const radius = join(folder, "radius-host");
    cpSync(resolve(import.meta.dirname, ".."), theme, { recursive: true, filter: (path) => !path.includes("radius-host") });
    cpSync(resolve(import.meta.dirname, "radius-host"), radius, { recursive: true });
    const page = await openPage(
      { plugins: [theme, ...(through ? [radius] : []), TEST_MODEL_PROVIDER], as: owner, viewport: PHONE, colorScheme: "dark" },
      context,
    );
    t.after(async () => {
      await page.close(context);
      rmSync(folder, { recursive: true, force: true });
    });
    const { browser, server } = page;
    const path = await server.host.root(async (ctx) => {
      const things = await ctx.get(Things, {});
      const workspace = await things.pi({}, ctx);
      const provider = await testModelProvider(server, { workspace, by: page.as }, context);
      const by = { kind: "person", person: page.as.person } as const;
      const input = { model: { provider, model: ids.model("faux-thinking"), thinking: "medium" } } as const;
      return `/w/${workspace}/${(await makeWorkspace(things, SessionWorkspace, { workspace, name: "Alpha", input, by }, ctx)).workspace}`;
    }, context);
    // As in Safari on an iPhone.
    await browser.call("Page.addScriptToEvaluateOnNewDocument", {
      source: `Object.defineProperty(Navigator.prototype, "standalone", { get: () => false });
      addEventListener("touchstart", (event) => { window.kept = event.defaultPrevented; });`,
    });
    await page.open(path);
    const drawer = `document.querySelector("[data-coding-drawer]")`;
    const settle = () => new Promise((done) => setTimeout(done, 600));
    const close = async () => {
      await browser.wait(`${drawer} !== null`);
      await settle();
      await browser.swipe(300, 600, 30, 600);
      await browser.wait(`${drawer} === null`);
      await settle();
    };
    const button = "[data-composer-footer] [data-loom-sidebar]";

    await browser.wait(`document.querySelector("${button}") && document.querySelector("[data-composer-footer] [data-loom-models]")`);
    if (process.env.THEME_SHOTS) await browser.screenshot(join(process.env.THEME_SHOTS, "phone-foot.png"));
    const [box, footer] = [await browser.box(button), await browser.box("[data-composer-footer]")];
    assert.ok(box.x < 24 && box.y > PHONE.height - 80 && footer.height < 50, JSON.stringify({ box, footer }));
    const model = await browser.box("[data-composer-footer] [data-loom-models]");
    assert.ok(Math.abs(box.y + box.height / 2 - model.y - model.height / 2) <= 1 && box.x + box.width <= model.x + 1, JSON.stringify({ box, model }));
    await browser.click(button);
    await close();

    // A page to go back to, as Safari's gesture needs one.
    await browser.evaluate("history.pushState(history.state, '', location.href)");
    assert.equal(await browser.evaluate("navigation.canGoBack"), true);
    await browser.swipe(4, 300, 280, 300);
    assert.equal(await browser.evaluate("window.kept"), true);
    await close();
    await browser.swipe(100, 300, 105, 500);
    assert.equal(await browser.evaluate("window.kept"), false, "the rest of the page still scrolls");

    // Safari lost the page's place: the page loads again.
    const lose = `void Object.defineProperty(Navigation.prototype, "currentEntry", { configurable: true, get: () => null })`;
    await browser.evaluate(`window.old = true; ${lose}; void window.dispatchEvent(new PopStateEvent("popstate"))`);
    await browser.wait(`window.old === undefined && document.querySelector("${button}")`);

    // Without that event, a tap on either button does the same, and then opens the sidebar.
    for (const each of [button, "[data-coding-rail-open]"]) {
      await browser.wait(`document.querySelector("${each}")`);
      await settle();
      await browser.evaluate(`window.old = true; ${lose}`);
      await browser.click(each);
      await browser.wait("window.old === undefined");
      await close();
    }
  });
