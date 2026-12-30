import assert from "node:assert/strict";
import { rm } from "node:fs/promises";
import { it, type TestContext } from "node:test";
import { BACKGROUND_CONTEXT as context, until, withTicks } from "@earendil-works/pi-roam/v1";
import { makeWorkspace, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionDefaultsKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { DESKTOP, ids, openPage, owner, PHONE, TEST_MODEL_PROVIDER, testModelProvider, type Viewport, within } from "@earendil-works/pi-roam/v1/testing";
import { pluginCopy } from "./plugin-copy.ts";

const ANSWER = [
  "The cache is written before the row is, so a crash in between leaves a **stale entry** behind.",
  "There are two ways out:",
  "- Write the row first and accept a short miss.\n- Keep the order and expire entries after a minute.",
  "I would write the row first. It needs no timer, and the miss costs one query.",
].join("\n\n");

async function answered(t: TestContext, viewport: Viewport) {
  const plugin = await pluginCopy();
  const page = await openPage({ plugins: [plugin, TEST_MODEL_PROVIDER], as: owner, viewport }, context);
  t.after(async () => {
    await page.close(context);
    await rm(plugin, { recursive: true });
  });
  const { browser, server } = page;
  const pi = await server.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
  const me = await owner(server, context);
  const by = { kind: "person", person: me.person } as const;
  const provider = await testModelProvider(server, { workspace: pi, by: me, script: [ANSWER, "Done."] }, context);
  const defaults = await until(
    (await server.host.get(OneThing, { kind: SessionDefaultsKind.name } as never, context)).thing,
    (id) => id !== "",
    within("the session defaults", context),
  );
  const client = await server.client(me, context);
  const session = await client.root(async (ctx) => {
    const thing = ids.thing(defaults, SessionDefaultsKind);
    const edit = withTicks(await ctx.get(SessionDefaultsKind.contract, { workspace: pi, thing }), "edit")!;
    await edit.setFields({ model: { provider, model: ids.model("faux-1"), thinking: "off" } }, ctx);
    return server.host.root(async (root) => {
      const made = { workspace: pi, name: "Cache order", input: {}, by };
      return (await makeWorkspace(await root.get(Things, {}), SessionWorkspace, made, root)).workspace;
    }, context);
  }, context);
  await page.open(`/w/${pi}/${session}`);
  await browser.type("[data-composer-field] [contenteditable]", "Why is the cache stale?");
  await browser.click("[data-composer-send]");
  await browser.wait(`document.querySelector("[data-transcript-answer]")?.textContent.includes("one query") === true`);
  return { page, browser, server, client, session };
}

const select = (words: string) => `(() => {
	const walker = document.createTreeWalker(document.querySelector("[data-transcript]"), NodeFilter.SHOW_TEXT);
	const nodes = [];
	let text = "";
	while (walker.nextNode()) {
		nodes.push([walker.currentNode, text.length]);
		text += walker.currentNode.data;
	}
	const at = text.indexOf(${JSON.stringify(words)});
	if (at < 0) return false;
	const point = (offset) => nodes.findLast(([, start]) => start < offset || start === 0);
	const [first, from] = point(at + 1);
	const [last, to] = point(at + ${words.length});
	getSelection().setBaseAndExtent(first, at - from, last, at + ${words.length} - to);
	return true;
})()`;
const chips = "[data-composer-field] [data-cite-chip]";
const FIELD = "[data-cite-panel] textarea";

for (const [name, viewport] of [
  ["desktop", DESKTOP],
  ["phone", PHONE],
] as const) {
  it(`cites, edits, removes and sends on a ${name}`, async (t) => {
    const { page, browser } = await answered(t, viewport);
    const shots = process.env.PI_ROAM_SHOTS;
    const shot = async (what: string) => {
      if (shots === undefined) return;
      for (const scheme of ["dark", "light"] as const) {
        await browser.colorScheme(scheme);
        await new Promise((done) => setTimeout(done, 700));
        await browser.screenshot(`${shots}/${name}-${what}-${scheme}.png`);
      }
    };
    const cite = async (words: string, comment: string) => {
      assert.equal(await browser.evaluate(select(words)), true, `"${words}" is on the page`);
      await browser.settled("[data-cite] button");
      await shot("button");
      if (viewport.phone) {
        const { x, y, width, height } = await browser.box("[data-cite] button");
        const touchPoints = [{ x: x + width / 2, y: y + height / 2 }];
        await browser.call("Input.dispatchTouchEvent", { type: "touchStart", touchPoints });
        await browser.call("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      } else await browser.click("[data-cite] button");
      await browser.wait(`document.activeElement?.matches(${JSON.stringify(FIELD)}) === true`);
      if (comment !== "") await browser.type(FIELD, comment);
      await shot("panel");
      await browser.click("[data-cite-save]");
      await browser.wait(`document.querySelector("[data-cite-panel]") === null`);
    };
    await cite("stale entry", "How long does it stay?");
    await cite("accept a short miss", "Not on checkout");
    await cite("It needs no timer", "");
    await browser.evaluate("new Promise((done) => setTimeout(done, 500)).then(() => location.reload())");
    await browser.wait(`document.querySelectorAll('${chips}').length === 3`);
    await shot("chips");

    await browser.click(chips);
    await browser.wait(`document.querySelector('${FIELD}')?.value === "How long does it stay?"`);
    await shot("edit");
    await browser.type(FIELD, " Days?");
    await browser.click("[data-cite-save]");
    await browser.wait(`document.querySelector('${chips}')?.textContent.includes("Days?") === true`);

    await browser.evaluate(`[...document.querySelectorAll('${chips}')].at(-1).setAttribute("data-last", "")`);
    await browser.click("[data-last]");
    await browser.click("[data-cite-remove]");
    await browser.wait(`document.querySelectorAll('${chips}').length === 2`);

    await browser.click("[data-composer-send]");
    await browser.wait(`document.querySelectorAll("[data-transcript] [data-cite-chip]").length === 2`);
    await browser.wait(`document.querySelectorAll("[data-transcript-answer]").length === 2`);
    await shot("sent");
    await browser.click("[data-transcript] [data-cite-chip]");
    await browser.wait(`document.querySelector("[data-cite-look]")?.textContent.includes("How long does it stay? Days?") === true`);
    await browser.settled("[data-cite-look]");
    await shot("look");
    assert.deepEqual(page.browser.errors, []);
    assert.deepEqual(page.server.errors, []);
  });
}
