import assert from "node:assert/strict";
import { cp, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { it, type TestContext } from "node:test";
import { BACKGROUND_CONTEXT as context, until, withTicks } from "@earendil-works/pi-roam/v1";
import { makeWorkspace, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionDefaultsKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
  callAnswer,
  DESKTOP,
  ids,
  openPage,
  owner,
  PHONE,
  TEST_MODEL_PROVIDER,
  testModelProvider,
  type Viewport,
  within,
} from "@earendil-works/pi-roam/v1/testing";
import { pluginCopy } from "./plugin-copy.ts";

const ANSWER = [
  "The cache is written before the row is, so a crash in between leaves a **stale entry** behind.",
  "There are two ways out:",
  "- Write the row first and accept a short miss.\n- Keep the order and expire entries after a minute.",
  "I would write the row first. It needs no timer, and the miss costs one query.",
].join("\n\n");

type Script = Parameters<typeof testModelProvider>[1]["script"];

async function answered(t: TestContext, viewport: Viewport, script: Script = [ANSWER, "Done."], others: readonly string[] = []) {
  const plugin = await pluginCopy();
  const page = await openPage({ plugins: [plugin, ...others, TEST_MODEL_PROVIDER], as: owner, viewport }, context);
  t.after(async () => {
    await page.close(context);
    await rm(plugin, { recursive: true });
  });
  const { browser, server } = page;
  const pi = await server.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
  const me = await owner(server, context);
  const by = { kind: "person", person: me.person } as const;
  const provider = await testModelProvider(server, { workspace: pi, by: me, script }, context);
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

type Browser = Awaited<ReturnType<typeof answered>>["browser"];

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

async function tap(browser: Browser, selector: string) {
  await browser.settled(selector);
  const { x, y, width, height } = await browser.box(selector);
  const touchPoints = [{ x: x + width / 2, y: y + height / 2 }];
  await browser.call("Input.dispatchTouchEvent", { type: "touchStart", touchPoints });
  await browser.call("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
}

/** Resolves once `element`, an expression, has kept its place for some frames: the chat scrolls to it and charts grow. */
const still = (element: string) => `new Promise((done) => {
  let last = "";
  let frames = 0;
  const look = () => {
    const now = JSON.stringify((${element}).getBoundingClientRect());
    frames = now === last ? frames + 1 : 0;
    last = now;
    if (frames === 10) done(true);
    else requestAnimationFrame(look);
  };
  look();
})`;

async function shoot(browser: Browser, name: string) {
  const shots = process.env.PI_ROAM_SHOTS;
  if (shots === undefined) return;
  for (const scheme of ["dark", "light"] as const) {
    await browser.colorScheme(scheme);
    await new Promise((done) => setTimeout(done, 700));
    await browser.screenshot(`${shots}/${name}-${scheme}.png`);
  }
}

for (const [name, viewport] of [
  ["desktop", DESKTOP],
  ["phone", PHONE],
] as const) {
  it(`cites, edits, removes and sends on a ${name}`, async (t) => {
    const { page, browser } = await answered(t, viewport);
    const shot = (what: string) => shoot(browser, `${name}-${what}`);
    const cite = async (words: string, comment: string) => {
      assert.equal(await browser.evaluate(select(words)), true, `"${words}" is on the page`);
      await browser.settled("[data-cite] button");
      await shot("button");
      if (viewport.phone) {
        await tap(browser, "[data-cite] button");
      } else await browser.click("[data-cite] button");
      await browser.wait(`document.activeElement?.matches(${JSON.stringify(FIELD)}) === true`);
      if (comment !== "") await browser.type(FIELD, comment);
      await shot("panel");
      await browser.click("[data-cite-save]");
      await browser.wait(`document.querySelector("[data-cite-panel]") === null`);
    };
    if (viewport.phone) {
      await browser.click("[data-cite-answer]");
      await browser.wait(`document.activeElement?.matches(${JSON.stringify(FIELD)}) === true`);
      await browser.click("[data-cite-cancel]");
      await browser.wait(`document.querySelector("[data-cite-panel]") === null`);
    }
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

const DIAGRAM = `Here is the order, one query at most.\n\n\`\`\`mermaid\nflowchart LR\n  A[Write the row] --> B[Fill the cache]\n\`\`\``;
const CARD = `root = Col([Title("Limits"), Text("Sea level is too high"), Button("Lower it", @ToAssistant("Lower it"))])`;
const PIXEL = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

/** A folder with only Loom's GenUI plugin. */
async function loomWithGenui(t: TestContext): Promise<string> {
  const loom = await mkdtemp(join(tmpdir(), "cite-genui-"));
  t.after(() => rm(loom, { recursive: true }));
  for (const path of ["extensions/genui", "extensions/whiteboard/use-dark.ts"])
    await cp(resolve(import.meta.dirname, "../../..", path), join(loom, path), { recursive: true });
  await writeFile(join(loom, "package.json"), JSON.stringify({ name: "loom", version: "0.0.0", type: "module", chord: { plugins: ["extensions/genui"] } }));
  return loom;
}

it("cites a card, a diagram, a picture and a whole answer", async (t) => {
  const loom = await loomWithGenui(t);
  await writeFile(join(loom, "shot.png"), Buffer.from(PIXEL, "base64"));
  const script = [callAnswer("yassimba__genui__cards__draw", { card: CARD }), DIAGRAM, callAnswer("read", { path: join(loom, "shot.png") }), "A red box."];
  const { page, browser } = await answered(t, DESKTOP, script, [loom]);
  const press = async (key: string, code: string, modifiers = 0) => {
    for (const type of ["rawKeyDown", "keyUp"])
      await browser.call("Input.dispatchKeyEvent", { type, key, code, modifiers, windowsVirtualKeyCode: key.toUpperCase().charCodeAt(0) });
  };
  const isMac = await browser.evaluate(`/Mac/.test(navigator.platform)`);
  const shortcut = () => press("m", "KeyM", 1 + (isMac ? 4 : 2));
  const field = () => browser.wait(`document.activeElement?.matches(${JSON.stringify(FIELD)}) === true`);
  const closed = () => browser.wait(`document.querySelector("[data-cite-panel]") === null`);
  const point = async (selector: string) => {
    await browser.call("Input.dispatchMouseEvent", { type: "mouseMoved", x: 1, y: 1 });
    await browser.wait(`document.querySelector("[data-cite]") === null`);
    await browser.wait(`document.querySelector(${JSON.stringify(selector)}) !== null`);
    await browser.evaluate(`document.querySelector(${JSON.stringify(selector)}).scrollIntoView({ block: "center" })`);
    await browser.settled(selector);
    const { x, y, width, height } = await browser.box(selector);
    await browser.call("Input.dispatchMouseEvent", { type: "mouseMoved", x: x + width / 2, y: y + height / 2 });
    await browser.settled("[data-cite] button");
  };
  const comment = async (words: string) => {
    await field();
    await browser.type(FIELD, words);
    await browser.click("[data-cite-save]");
    await closed();
  };

  await point("[data-genui-card]");
  await shoot(browser, "card-button");
  await browser.click("[data-cite] button");
  await field();
  await shoot(browser, "card-panel");
  await comment("Which sea?");
  assert.match(String(await browser.evaluate(`document.querySelector('${chips}').textContent`)), /Card .*Limits.*Which sea\?/);

  await point('[data-transcript-answer] figure[role="img"]');
  await shoot(browser, "diagram-button");
  await browser.click("[data-cite] button");
  await comment("Add the timer");

  await browser.click("[data-cite-answer]");
  await field();
  await browser.type(FIELD, "Too long");
  await browser.click("[data-cite-cancel]");
  await shoot(browser, "discard");
  assert.equal(await browser.evaluate(`document.querySelector('${FIELD}')?.value`), "Too long");
  await browser.click("[data-cite-cancel]");
  await closed();

  await shortcut();
  await field();
  await shoot(browser, "answer-panel");
  await comment("Shorter please");
  assert.equal(await browser.evaluate(select("Sea level")), true);
  await shortcut();
  await field();
  await comment("Above what?");
  await shoot(browser, "all-chips");
  const texts = await browser.evaluate(`[...document.querySelectorAll('${chips}')].map((chip) => chip.textContent)`);
  assert.match(String(texts), /Diagram .*Write the row.*Add the timer.*Answer .*Here is the order.*Shorter please.*“Sea level”.*Above what\?/);

  await browser.type("[data-composer-field] [contenteditable]", "Look at the picture");
  await browser.click("[data-composer-send]");
  await browser.wait(`document.querySelector("[data-transcript]").textContent.includes("A red box.")`);
  await browser.evaluate(`[...document.querySelectorAll("[data-transcript] button")].findLast((each) => /Read/.test(each.textContent)).click()`);
  await browser.wait(`document.querySelector("[data-transcript-steps] [data-step] button") !== null`);
  await browser.evaluate(`document.querySelector("[data-transcript-images]") ?? document.querySelector("[data-transcript-steps] [data-step] button").click()`);
  await point("[data-transcript-image=loaded]");
  await shoot(browser, "picture-button");
  await browser.click("[data-cite] button");
  await comment("Make it red");
  assert.match(String(await browser.evaluate(`document.querySelector('${chips}').textContent`)), /Picture.*Make it red/);
  assert.deepEqual(page.browser.errors, []);
  assert.deepEqual(page.server.errors, []);
});

it("shows Cite after a tap on a diagram", async (t) => {
  const { page, browser } = await answered(t, PHONE, [DIAGRAM]);
  await tap(browser, '[data-transcript-answer] figure[role="img"] svg');
  await browser.settled("[data-cite] button");
  await shoot(browser, "phone-diagram");
  await tap(browser, "[data-cite] button");
  await browser.wait(`document.activeElement?.matches(${JSON.stringify(FIELD)}) === true`);
  assert.equal(await browser.evaluate(`document.querySelector("[data-cite-path]").textContent`), "DiagramWrite the row → Fill the cache");
  await shoot(browser, "phone-diagram-panel");
  assert.deepEqual(page.browser.errors, []);
});

const PARTS = `root = Col([Title("Trips"), Chart("bar", rows, "day", ["trips"]), Chart("line", rows, "day", ["trips"], null, null, null, null, null, null, null, 120), Sankey([{from: "Solar", to: "Homes", value: 5}, {from: "Wind", to: "Homes", value: 9}]), costs, Row([Badge("New"), Button("Go", @ToAssistant("go"))])])
rows = [{day: "Mon", trips: 3}, {day: "Tue", trips: 8}, {day: "Wed", trips: 5}]
costs = Table(["What", "Price"], [["Bread", 4], [Text("Milk"), Badge("low")]])`;
const drawn = (...diagrams: string[]) => ["Write first, one query.", ...diagrams.map((each) => `\`\`\`mermaid\n${each}\n\`\`\``)].join("\n\n");
const DIAGRAMS = drawn(
  "classDiagram\n  class Cache {\n    +fill() void\n  }\n  Cache --> Row : reads",
  "flowchart LR\n  subgraph S [Group]\n    A[Write] --> B[Fill]\n  end\n  B --> C[Done]",
  "stateDiagram-v2\n  Idle --> Busy: go\n  Busy --> Idle",
  "sequenceDiagram\n  autonumber\n  loop Every minute\n    Ann->>Bob: Hi there\n  end",
  "erDiagram\n  CUSTOMER ||--o{ ORDER : places",
);

it("cites one part of a diagram, a chart and a card, or a bigger part around it", async (t) => {
  const script = [callAnswer("yassimba__genui__cards__draw", { card: PARTS }), DIAGRAMS];
  const { page, browser } = await answered(t, DESKTOP, script, [await loomWithGenui(t)]);
  const steps = `[...document.querySelectorAll("[data-cite-path] button")].map((step) => step.textContent)`;
  const cite = async (element: string, name: string, widen?: string) => {
    await browser.wait(`(${element}) != null`);
    await browser.evaluate(`(${element}).scrollIntoView({ block: "center" })`);
    await browser.evaluate(still(element));
    await browser.call("Input.dispatchMouseEvent", { type: "mouseMoved", x: 5, y: 400 });
    await browser.wait(`document.querySelector("[data-cite]") === null`);
    const middle = `(() => { const { x, y, width, height } = (${element}).getBoundingClientRect(); return [x + width / 2, y + height / 2]; })()`;
    const [x, y] = (await browser.evaluate(middle)) as [number, number];
    for (const by of [3, 0]) await browser.call("Input.dispatchMouseEvent", { type: "mouseMoved", x: x + by, y });
    await browser.settled("[data-cite] button");
    const outline = `(() => {
      const [marked, more] = document.querySelectorAll("[data-cite-marked]");
      const { left, right, top, bottom, width, height } = marked.getBoundingClientRect();
      const isAround = left <= ${x} && right >= ${x} && top <= ${y} && bottom >= ${y};
      return { isAround: more === undefined && isAround && getComputedStyle(marked).outlineStyle === "solid", size: width * height };
    })()`;
    const small = (await browser.evaluate(outline)) as { isAround: boolean; size: number };
    assert.ok(small.isAround, `the outline is around the ${name}`);
    // In one color scheme: a change redraws the chart, and then nothing is under the pointer until it moves.
    if (process.env.PI_ROAM_SHOTS !== undefined) await browser.screenshot(`${process.env.PI_ROAM_SHOTS}/part-${name}.png`);
    await browser.click("[data-cite] button");
    await browser.wait(`document.activeElement?.matches(${JSON.stringify(FIELD)}) === true`);
    const path = await browser.evaluate(steps);
    if (widen !== undefined) {
      await browser.evaluate(`[...document.querySelectorAll("[data-cite-path] button")].find((step) => step.textContent === ${JSON.stringify(widen)}).click()`);
      await browser.wait(`document.querySelector("[data-cite-path] [aria-pressed=true]")?.textContent === ${JSON.stringify(widen)}`);
      const big = (await browser.evaluate(outline)) as typeof small;
      // A diagram draws a group beside its boxes in the page.
      assert.ok(big.size > small.size, "the outline moved to the bigger part");
    }
    await shoot(browser, `part-${name}-panel`);
    await browser.click("[data-cite-save]");
    await browser.wait(`document.querySelector("[data-cite-panel]") === null`);
    const chip = await browser.evaluate(`[...document.querySelectorAll(${JSON.stringify(chips)})].at(-1).textContent`);
    return [path, chip];
  };
  const shape = (chart: number, selector: string, at: number) =>
    `[...document.querySelectorAll("[data-genui-chart]")[${chart}]?.querySelectorAll(${JSON.stringify(selector)}) ?? []].at(${at})`;
  const inDiagram = (figure: number, selector: string) =>
    `document.querySelectorAll("[data-transcript-answer] figure")[${figure}]?.querySelector(${JSON.stringify(selector)})`;
  const inCard = (selector: string) => `document.querySelector(${JSON.stringify(`[data-genui-card] ${selector}`)})`;
  // The chat keeps going back to its end until someone scrolls.
  await browser.wait(`document.querySelectorAll("[data-transcript-answer] figure[data-state=drawn]").length === 5`);
  await browser.evaluate(still(`document.querySelector("figure")`));
  const top = await browser.evaluate(`document.querySelector("figure").getBoundingClientRect().y`);
  await browser.call("Input.dispatchMouseEvent", { type: "mouseWheel", x: 790, y: 400, deltaX: 0, deltaY: -300 });
  await browser.wait(`document.querySelector("figure").getBoundingClientRect().y !== ${top}`);
  const cites = [];
  const expected = [];
  for (const [element, name, path, chip, widen] of [
    [`document.querySelector('figure [data-id="Row"]')`, "box", ["Diagram 1", "Row"], "Diagram 1 › Row"],
    [`document.querySelector("figure .pele-member")`, "member", ["Diagram 1", "Cache", "+fill() : void"], "Diagram 1 › +fill() : void"],
    [inDiagram(1, '[data-id="A"]'), "grouped", ["Diagram 2", "Group", "Write"], "Diagram 2 › Group", "Group"],
    [inDiagram(1, '.pele-edge[data-id^="L_B_C"] path'), "arrow", ["Diagram 2", "Fill → Done"], "Diagram 2 › Fill → Done"],
    [inDiagram(2, ".pele-edge:nth-child(2) path"), "transition", ["Diagram 3", "Arrow 2"], "Diagram 3 › Arrow 2"],
    [inDiagram(3, ".pele-message path"), "message", ["Diagram 4", "loop [Every minute]", "Hi there"], "Diagram 4 › Hi there"],
    [inDiagram(4, ".pele-edge-label"), "relation", ["Diagram 5", "CUSTOMER → ORDER (places)"], "Diagram 5 › CUSTOMER → ORDER (places)"],
    [shape(0, 'path[fill="#0285ff"]', 1), "bar", ["Card", "Chart 1", "Tue, trips: 8"], "Card › Tue, trips: 8"],
    [
      `[...document.querySelectorAll("[data-genui-chart] text")].find((text) => text.textContent === "Wed")`,
      "axis",
      ["Card", "Chart 1", "Axis “Wed”"],
      "Card › Axis “Wed”",
    ],
    [
      shape(1, 'path[fill="#fff"], path[stroke="#0285ff"][fill^="rgb"], path[stroke="#0285ff"]:not([fill="none"])', 1),
      "point",
      ["Card", "Chart 2", "Tue, trips: 8"],
      "Card › Tue, trips: 8",
    ],
    [shape(2, 'path[fill^="url"]', 0), "link", ["Card", "Sankey", "Solar → Homes: 5"], "Card › Solar → Homes: 5"],
    [inCard("tbody tr:nth-child(2) td"), "cell", ["Card", "Table", "Row 2", "What: “Milk”"], "Card › Row 2", "Row 2"],
    [inCard(".openui-intelligent-badge"), "badge", ["Card", "Table", "Row 2", "Price: “low”"], "Card “Trips What Price Bread 4 Milk low New”", "Card"],
    [inCard(".openui-intelligent-row button"), "button", ["Card", "Button “Go”"], "Card › Button “Go”"],
  ] as const) {
    cites.push([name, ...(await cite(element, name, widen))]);
    expected.push([name, path, chip]);
  }
  assert.deepEqual(cites, expected);
  // The last chip, the button, is made bigger afterwards.
  await browser.evaluate(`[...document.querySelectorAll(${JSON.stringify(chips)})].at(-1).click()`);
  await browser.wait(`document.querySelector("[data-cite-panel=edit] [data-cite-path] button:first-child") !== null`);
  await browser.click("[data-cite-path] button:first-child");
  await browser.click("[data-cite-save]");
  await browser.wait(`[...document.querySelectorAll(${JSON.stringify(chips)})].at(-1).textContent.startsWith("Card “Trips")`);
  assert.deepEqual(page.browser.errors, []);
});
