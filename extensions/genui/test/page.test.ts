import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, before, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, idOf, type SessionId, sessionOf, ThingsList, type TypedPath, until, uuidv7 } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentConversation, AgentKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { callAnswer, DESKTOP, ids, type OpenedPage, openPage, owner, TEST_MODEL_PROVIDER, testModelProvider, within } from "@earendil-works/pi-roam/v1/testing";
import { DRAW_TOOL } from "../own.ts";

// Test a copy, because Pi Roam can't build a plugin from a folder that holds Pi Roam itself, here in node_modules.
const loom = mkdtempSync(join(tmpdir(), "genui-"));
const plugins = ["extensions/genui", "extensions/gauge"];
for (const path of ["extensions/genui", "extensions/whiteboard/use-dark.ts"])
  cpSync(resolve(import.meta.dirname, "../../..", path), join(loom, path), { recursive: true });
const gauge = join(loom, "extensions/gauge");
cpSync(join(import.meta.dirname, "gauge"), gauge, { recursive: true });
// The example gets Loom the way another repository does: from npm, so only with the files that Loom publishes.
const { version, exports, files } = JSON.parse(readFileSync(resolve(import.meta.dirname, "../../../package.json"), "utf8"));
const published = join(gauge, "node_modules/@yassimba/loom");
for (const path of files.filter((file: string) => file.startsWith("extensions/genui/")))
  cpSync(resolve(import.meta.dirname, "../../..", path), join(published, path));
writeFileSync(join(published, "package.json"), JSON.stringify({ name: "@yassimba/loom", version, type: "module", exports }));
writeFileSync(join(gauge, "package.json"), JSON.stringify({ name: "gauge", private: true, type: "module", dependencies: { "@yassimba/loom": version } }));
writeFileSync(join(loom, "package.json"), JSON.stringify({ name: "loom", version: "0.0.0", type: "module", chord: { plugins } }));

const GRID = `root = Col([Title("Grid"), CablePicker($cable), Outage($cable), Level("Load", 80), Button("Tell me more", @ToAssistant("Tell me more"))])
$cable = ""`;
const BAD = `root = Col([Title("Limits"), Level("Sea", $level), Button("Lower", @Set($level, 5)), Button("Flood", @Set($many, 10000)), Col(@Each(@Range(0, $many), "a", Col(@Each(@Range(0, $many), "b", Text("x")))))])
$level = 2000
$many = 1`;
const OWN = `root = Col([Title("Plan"), row, Chart("bar", rows, "day", ["done"]), Table(["Day", "Done"], [["Mon", 3], ["Tue", Badge("5", "success")]]), Slider($seats, 1, 50, 1, "Seats"), Text("Together " + @Format($seats * 29, "currency", 0, "EUR")), Select($city, ["Breda", "Tilburg"], "City"), DatePicker($day, "Start"), Checkbox($sure, "I am sure"), Math("E = mc^2"), Code("const a = 1;", "ts"), Celebration($sure), Col(ticks), Text(@Count($got) + " picked: " + @Join($got, " and "))])
$got = []
ticks = @Each(["Tent", "Stove"], "x", Pressable([Row([Icon(@Includes($got, x) ? "square-check" : "square"), Text("Take " + x)], 2, "center")], @Set($got, @Toggle($got, x)), @Includes($got, x), 3))
$seats = 10
$city = "Breda"
$day = ""
$sure = false
rows = [{day: "Mon", done: 3}, {day: "Tue", done: 5}, {day: "Wed", done: 2}]
row = Row([Button("First", @Set($seats, 1)), Button("Second", @Set($seats, 2), "outline"), Badge("New", "info", "star"), Icon("map-pin")], 2, "center")`;
const CHARTS = [
  `root = Col([Title("Trips"), Chart("bar", rows, "day", ["trips", "seats"], $day, null, null, null, ["seats"], ["seats"], [{at: 9, label: "Target"}]), Text("Picked " + $day), Heatmap(cells, "day", "hour", "n", $x, $y, "trips"), Text("Cell " + $x + $y), Chart("donut", rows, "day", ["trips"], $day, "trips"), Chart("scatter", rows, "seats", ["trips"])])
$day = ""
$x = ""
$y = ""
rows = [{day: "Mon", trips: 3, seats: 40}, {day: "Tue", trips: 8, seats: 65}, {day: "Wed", trips: 5, seats: 20}]
cells = [{day: "Mon", hour: "9:00", n: 3}, {day: "Tue", hour: "9:00", n: 14}, {day: "Mon", hour: "10:00", n: 7}, {day: "Tue", hour: "10:00", n: 1}]`,
  `root = Col([Sankey([{from: "Solar", to: "Grid", value: 5}, {from: "Wind", to: "Grid", value: 9}, {from: "Grid", to: "Homes", value: 8}, {from: "Grid", to: "Industry", value: 6}], $a, "GW"), Treemap(items, $b, "MB"), Sunburst(items, $b, "MB"), Tree(items, $b)])
$a = ""
$b = ""
items = [{name: "App"}, {name: "Images", value: 40, parent: "App"}, {name: "Code", value: 25, parent: "App"}, {name: "Data"}, {name: "Logs", value: 30, parent: "Data"}, {name: "Cache", value: 12, parent: "Data"}]`,
  `root = Col([Network([{id: "a", label: "Web", group: "Apps"}, {id: "b", label: "API", group: "Apps"}, {id: "c", label: "Database", group: "Storage"}], [{from: "a", to: "b", label: "HTTP"}, {from: "b", to: "c"}], $n, "force", true), Row([Gauge(72, 100, "Load", "%", [{to: 60, color: "success"}, {to: 85, color: "warning"}, {to: 100, color: "danger"}])]), Radar([{p: "Speed", a: 8, b: 5}, {p: "Price", a: 4, b: 9}, {p: "Range", a: 7, b: 6}, {p: "Comfort", a: 6, b: 8}], "p", ["a", "b"], 10)])
$n = ""`,
  `root = Col([Button("Explain", @ToAssistant("Explain the charts")), Boxplot(@Each(@Range(0, 40), "i", {team: i % 2 == 0 ? "North" : "South", ms: i * i % 37 + (i == 7 ? 90 : 0)}), "team", "ms", $t, "ms"), Funnel([{name: "Visit", value: 1200}, {name: "Sign up", value: 300}, {name: "Pay", value: 80}], $f), CalendarHeatmap([{d: "2026-11-03", n: 4}, {d: "2026-11-17", n: 9}, {d: "2026-12-05", n: 2}, {d: "2026-12-24", n: 7}], "d", "n", $d), Chart("line", @Each(@Range(0, 90), "i", {i: "Day " + i, v: i * 7 % 31}), "i", ["v"])])
$t = ""
$f = ""
$d = ""`,
];
/** What another plugin reads as the names of the parts around `element`, once the pointer is on it. */
const partsAt = (element: string) => `(() => {
  const element = ${element};
  element.dispatchEvent(new PointerEvent("pointerover", { bubbles: true }));
  const names = [];
  for (let part = element.closest("[data-genui-part]"); part; part = part.parentElement.closest("[data-genui-part]")) names.unshift(part.getAttribute("data-genui-part"));
  return names.join(" > ");
})()`;
const node = Number(process.versions.node.split(".")[0]);

type AsPerson = Parameters<Awaited<ReturnType<OpenedPage["server"]["client"]>>["root"]>[0];
const asPerson = async <T>(page: OpenedPage, act: AsPerson) => (await (await page.server.client(page.as, context)).root(act, context)) as T;
const chatOf = async (session: SessionId, ctx: Parameters<AsPerson>[0]) => {
  const { list } = await ctx.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
  const [row] = (await until(list, ({ rows }) => rows.length > 0, within("the agent", ctx))).rows;
  const { main } = await ctx.get(AgentKind.contract, { workspace: session, thing: idOf(AgentKind, row!)! });
  const conversation = (await until(main, (key) => key !== null, within("its conversation", ctx)))!;
  return ctx.get(AgentConversation, { session, conversation });
};
const say = (page: OpenedPage, session: SessionId, text: string) =>
  asPerson(page, async (ctx) => {
    await (await chatOf(session, ctx)).submit!({ parts: [text], whenBusy: "followUp", requestId: uuidv7() }, ctx);
  });
const sessionWith = (page: OpenedPage, script: Parameters<typeof testModelProvider>[1]["script"], folder?: string) =>
  page.server.host.root(async (ctx) => {
    const things = await ctx.get(Things, {});
    const by = { kind: "person", person: page.as.person } as const;
    const pi = await things.pi({}, ctx);
    const workspace = folder
      ? (await makeWorkspace(things, Project, { workspace: pi, name: "App", input: { folder: folder as TypedPath }, by }, ctx)).workspace
      : pi;
    const provider = await testModelProvider(page.server, { workspace, by: page.as, script }, context);
    const input = { model: { provider, model: ids.model("faux-1"), thinking: "off" } } as const;
    return sessionOf((await makeWorkspace(things, SessionWorkspace, { workspace, name: "Grid", input, by }, ctx)).workspace);
  }, context);

describe("cards in a chat", { skip: node < 26 && "Roam's session workers need Node 26" }, () => {
  let page: OpenedPage;
  let session: SessionId;
  const ask = (text: string) => say(page, session, text);
  const said = () => asPerson<string>(page, async (ctx) => JSON.stringify(await (await chatOf(session, ctx)).entries!({ limit: 50 }, ctx)));
  const see = (expression: string) => page.browser.wait(expression);
  const click = async (element: string) => {
    const place = `(() => { const { x, y, width, height } = ${element}.getBoundingClientRect(); return [x + width / 2, y + height / 2]; })()`;
    await page.browser.evaluate(`${element}.scrollIntoView({ block: "center" })`);
    await see(`(() => { const now = String(${place}); const isStill = window.genuiPlace === now; window.genuiPlace = now; return isStill; })()`);
    const [x, y] = (await page.browser.evaluate(place)) as [number, number];
    for (const type of ["mousePressed", "mouseReleased"]) await page.browser.call("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
  };
  const press = (label: string) =>
    click(`[...document.querySelectorAll("[data-genui-card] button")].findLast((each) => each.innerText.trim() === ${JSON.stringify(label)})`);
  const text = `[...document.querySelectorAll("[data-genui-card]")].map((card) => card.innerText).join("\\n")`;
  const shot = (name: string) => (process.env.SHOTS ? page.browser.screenshot(join(process.env.SHOTS, `${name}.png`)) : undefined);

  before(async () => {
    page = await openPage({ plugins: [loom, TEST_MODEL_PROVIDER], as: owner, viewport: DESKTOP }, context);
    session = await sessionWith(page, [
      callAnswer(DRAW_TOOL, { parts: ["Outage", "CablePicker", "Level"] }),
      callAnswer(DRAW_TOOL, { card: "root = Col([Outage()])" }),
      callAnswer(DRAW_TOOL, { card: GRID }),
      "Drawn.",
      "More.",
      callAnswer(DRAW_TOOL, { card: OWN }),
      "Drawn too.",
      callAnswer(DRAW_TOOL, { card: BAD }),
      "Drawn at last.",
      ...CHARTS.flatMap((card, at) => [callAnswer(DRAW_TOOL, { card }), `Charts ${at}.`]),
      "More again.",
    ]);
    await page.open(`/at/w/${session}?app=pi.coding.app`);
    await ask("What if a cable fails?");
  });
  after(() => page?.close(context));

  it("draws the agent's card, after it told the agent what was wrong with the first", async () => {
    await see(`${text}.includes("Tell me more")`);
    await shot("card");
    assert.equal(await page.browser.evaluate(`document.querySelectorAll("[data-genui-card]").length`), 1);
    const all = await said();
    assert.match(all, /Outage\(cable\)/);
    assert.match(all, /Not shown, fix and send the whole card again/);
  });

  it("shows nothing that waits for a choice, then the data of the choice", async () => {
    assert.equal(await page.browser.evaluate(`document.querySelector("[data-outage]")`), null);
    assert.equal(await page.browser.evaluate(`document.querySelector("[data-genui-card] meter").value`), 80);
    await press("Cable A1");
    await see(`document.querySelector("[data-outage='A1']")?.innerText === "Close the switch at Station of A1"`);
    await shot("picked");
  });

  it("says why data did not come, and tries again", async () => {
    await press("Cable broken");
    await see(`${text}.includes("The grid did not answer.") && !document.querySelector("[data-outage]")`);
    await press("Try again");
    await see(`document.querySelector("[data-outage='broken']")?.innerText === "Close the switch at Station of broken"`);
  });

  it("sends what someone picked along with their click", async () => {
    await press("Tell me more");
    await see(`document.body.innerText.includes("cable: broken")`);
    assert.ok((await said()).includes("Tell me more\\n\\ncable: broken"));
  });

  it("keeps the choice after a reload", async () => {
    await press("Cable A1");
    await see(`document.querySelector("[data-outage='A1']")`);
    // The session's worker stops while nobody looks.
    await page.browser.call("Page.navigate", { url: "about:blank" });
    await new Promise((done) => setTimeout(done, 1000));
    await page.open(`/at/w/${session}?app=pi.coding.app`);
    await see(`document.querySelector("[data-outage='A1']")`);
  });

  it("says which plugin is gone, and keeps the rest of the card", async () => {
    const web = join(gauge, "web.tsx");
    const whole = readFileSync(web, "utf8");
    const rollOut = async (text: string) => {
      writeFileSync(web, text);
      await until(page.server.plugins, ({ dirty }) => dirty.length > 0, within("the change", context));
      await page.server.apply(context);
    };
    await rollOut(whole.replace("registerRenderer(Outage,", 'registerRenderer({ ...Outage, name: "Other" },'));
    await see(`${text}.includes("Outage needs the plugin Test grid.") && ${text}.includes("Tell me more")`);
    await shot("gone");
    await rollOut(whole);
    await see(`document.querySelector("[data-outage='A1']")`);
  });

  it("draws OpenUI's own parts by the rules of Pi's page", async () => {
    await ask("Plan the week");
    const last = `[...document.querySelectorAll("[data-genui-card]")].at(-1)`;
    await see(`${last}?.innerText.includes("Together €290") && ${last}.querySelector("math") && ${last}.querySelector("[data-genui-chart] svg")`);
    for (const [selector, names] of [
      ["[role=heading]", "Title “Plan”"],
      [".openui-intelligent-row button", "Button “First”"],
      [".openui-intelligent-badge span", "Badge “New”"],
      ["[data-genui-chart] rect", "Chart"],
      ["thead th", "Table > Header > “Day”"],
      ["tbody tr:nth-child(2) .openui-intelligent-badge span", "Table > Row 2 > Done: “5”"],
      ["input[type=range]", "Slider “Seats”"],
      ["[role=checkbox]", "Checkbox “I am sure”"],
      ["math mi", "Formula"],
      ["pre code", "Code"],
      [".openui-intelligent-pressable .openui-intelligent-text", "Option “Take Tent”"],
    ])
      assert.equal(await page.browser.evaluate(partsAt(`${last}.querySelector(${JSON.stringify(selector)})`)), names);
    await press("Second");
    await see(`${last}.innerText.includes("Together €58")`);
    const ticked = (name: string) => `[...${last}.querySelectorAll("[role=button]")].find((one) => one.innerText.trim() === "Take ${name}")`;
    for (const [name, now] of [
      ["Tent", "1 picked: Tent"],
      ["Stove", "2 picked: Tent and Stove"],
      ["Tent", "1 picked: Stove"],
    ]) {
      await click(ticked(name));
      await see(`${last}.innerText.includes("${now}")`);
    }
    await see(`getComputedStyle(${ticked("Stove")}).boxShadow.endsWith("0px 0px 0px 2px") && getComputedStyle(${ticked("Tent")}).boxShadow === "none"`);
    assert.equal(await page.browser.evaluate(`${ticked("Stove")}.querySelector("svg").innerHTML === ${ticked("Tent")}.querySelector("svg").innerHTML`), false);
    await page.browser.evaluate(`${ticked("Stove")}.scrollIntoView({ block: "center" })`);
    await shot("ticks");
    await page.browser.evaluate(`${last}.scrollIntoView({ block: "start" })`);
    await shot("own");
    await click(`${last}.querySelector("[role=combobox]")`);
    await see(`[...document.querySelectorAll("[role=option]")].some((one) => one.innerText.includes("Tilburg"))`);
    await shot("menu");
    await page.browser.call("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
    await see(`!document.querySelector("[role=option]") && getComputedStyle(document.body).pointerEvents !== "none"`);
    await page.browser.evaluate(`document.documentElement.dataset.colorScheme = "light"`);
    await see(`getComputedStyle(${last}.querySelector("[class*=openui-intelligent-theme]") ?? ${last}.firstElementChild).colorScheme === "light"`);
    await shot("light");
  });

  it("keeps the rest when a part fails or would never end", async () => {
    await ask("Show the limits");
    const last = `[...document.querySelectorAll("[data-genui-card]")].at(-1)`;
    await see(
      `${last}?.innerText.includes("Level can't be shown.") && ${last}.innerText.includes("Limits") && document.body.innerText.includes("Drawn at last.")`,
    );
    await press("Lower");
    await see(`${last}.querySelector("meter")?.value === 5`);
    await press("Flood");
    await see(`${last}.innerText.includes("A part of this card no longer works") || ${last}.innerText.includes("This card can't be shown")`);
    await shot("flood");
  });

  it("draws each kind of chart, and lets the card follow a click", async () => {
    const last = `[...document.querySelectorAll("[data-genui-card]")].at(-1)`;
    for (const [at, count] of [4, 4, 3, 4].entries()) {
      await ask(`Charts ${at}`);
      await see(`document.body.textContent.includes("Charts ${at}.")`);
      // A card far below the view is not drawn yet.
      if (at > 0) await page.browser.evaluate(`${last}.scrollIntoView({ block: "start" })`);
      await see(`${last}.querySelectorAll("[data-genui-chart] svg").length === ${count}`);
      await see(`[...${last}.querySelectorAll("[data-genui-chart] svg")].every((svg) => svg.querySelectorAll("path").length > 1)`);
      assert.ok(!((await page.browser.evaluate(text)) as string).includes("Chart can't be shown"));
      if (process.env.SHOTS) {
        await new Promise((done) => setTimeout(done, 600));
        await page.browser.evaluate(`${last}.scrollIntoView({ block: "start" })`);
        await shot(`charts-${at}`);
        await page.browser.evaluate(`${last}.scrollIntoView({ block: "end" })`);
        await shot(`charts-${at}-end`);
      }
      if (at > 0) continue;
      const bar = `[...${last}.querySelectorAll("[data-genui-chart] svg path[fill='#0285ff']")].sort((a, b) => b.getBoundingClientRect().height - a.getBoundingClientRect().height)[0]`;
      // The chat follows its end until someone scrolls.
      const top = `${last}.getBoundingClientRect().y`;
      const before = await page.browser.evaluate(top);
      await page.browser.call("Input.dispatchMouseEvent", { type: "mouseWheel", x: 790, y: 400, deltaX: 0, deltaY: -300 });
      await see(`${top} !== ${before}`);
      // Bars grow when a chart opens.
      await see(`${bar}?.getBoundingClientRect().height > 120`);
      await click(bar);
      await see(`${last}.innerText.includes("Picked Tue")`);
      await click(bar);
      await see(`!${last}.innerText.includes("Picked Tue")`);
    }
  });

  it("says what a click sent, and goes down to the answer", async () => {
    await press("Explain");
    await see(`document.querySelector("[data-genui-card] [role=status]")?.innerText === "Sent: Explain the charts"`);
    await see(`document.body.textContent.includes("More again.")`);
    await see(
      `(() => { const list = document.querySelector("[data-transcript-scroller]"); return list.scrollHeight - list.clientHeight - list.scrollTop < 2; })()`,
    );
    await page.browser.evaluate(`document.querySelector("[data-genui-card] [role=status]").scrollIntoView({ block: "center" })`);
    await shot("sent");
  });

  it("breaks nothing else on the page", () => {
    const others = page.browser.errors.filter((error) => !error.includes("too much"));
    assert.deepEqual([others, page.server.errors], [[], []]);
  });
});

describe("a page that was open before GenUI", { skip: node < 26 && "Roam's session workers need Node 26" }, () => {
  it("offers to reload, and then shows the card", async () => {
    const late = mkdtempSync(join(tmpdir(), "genui-late-"));
    cpSync(loom, late, { recursive: true });
    const server = join(late, "extensions/genui/server.ts");
    const whole = readFileSync(server, "utf8");
    writeFileSync(server, whole.replace(/scripts: \[.*\]/, "scripts: []"));
    const page = await openPage({ plugins: [late, TEST_MODEL_PROVIDER], as: owner, viewport: DESKTOP }, context);
    try {
      const session = await sessionWith(page, [callAnswer(DRAW_TOOL, { card: 'root = Col([Title("Hello")])' }), "Drawn."]);
      await page.open(`/at/w/${session}?app=pi.coding.app`);
      writeFileSync(server, whole);
      await until(page.server.plugins, ({ dirty }) => dirty.length > 0, within("the change", context));
      await page.server.apply(context);
      await say(page, session, "Hi");
      await page.browser.wait(`document.body.innerText.includes("Reload this page to see the card.")`);
      await page.browser.evaluate(`[...document.querySelectorAll("[data-genui-card] button")].at(-1).click()`);
      await page.browser.wait(`document.querySelector("[data-genui-card]")?.innerText.includes("Hello")`);
    } finally {
      await page.close(context);
      rmSync(late, { recursive: true, force: true });
    }
  });
});

after(() => rmSync(loom, { recursive: true, force: true }));

describe("a picture with notes", { skip: node < 26 && "Roam's session workers need Node 26" }, () => {
  it("stays in the chat after its file is gone, with notes that light up", async () => {
    const app = realpathSync(mkdtempSync(join(tmpdir(), "genui-app-")));
    const file = join(app, "flow.png");
    cpSync(resolve(import.meta.dirname, "../../../docs/assets/engineering-flow.png"), file);
    writeFileSync(join(app, "text.png"), "Not a picture");
    const page = await openPage({ plugins: [loom, TEST_MODEL_PROVIDER], as: owner, viewport: DESKTOP }, context);
    const see = (expression: string) => page.browser.wait(expression);
    const press = (element: string) => page.browser.evaluate(`document.querySelector(${JSON.stringify(element)}).click()`);
    const shot = (name: string) => (process.env.SHOTS ? page.browser.screenshot(join(process.env.SHOTS, `${name}.png`)) : undefined);
    const notes = `[{x: 5, y: 5, width: 40, height: 20, title: "The start", text: "Everything begins here"}, {x: 70, y: 60, title: "A point", color: "danger"}]`;
    let kept: string | undefined;
    try {
      const session = await sessionWith(
        page,
        [
          callAnswer(DRAW_TOOL, { parts: ["Screenshot"] }),
          callAnswer(DRAW_TOOL, { card: `root = Col([Screenshot("gone.png"), Screenshot("text.png")])` }),
          callAnswer(DRAW_TOOL, { card: `root = Col([Title("Flow"), Screenshot(${JSON.stringify(file)}, ${notes}, $n), Text("Note " + $n)])\n$n = ""` }),
          "Drawn.",
        ],
        app,
      );
      await page.open(`/at/w/${session}?app=pi.coding.app`);
      await say(page, session, "Show the flow");
      const isShown = `document.querySelector("[data-genui-screenshot] img")?.naturalWidth === 1680 && document.body.innerText.includes("Drawn.")`;
      await see(isShown);
      const said = await asPerson<string>(page, async (ctx) => JSON.stringify(await (await chatOf(session, ctx)).entries!({ limit: 50 }, ctx)));
      kept = /"([^"]+)\/[0-9a-f]{16}-flow\.png"/.exec(said)?.[1];
      assert.ok(kept);
      assert.match(said, /can't use gone.png: there is no such file/);
      assert.match(said, /can't use text.png: it is not a picture/);

      rmSync(file);
      await page.open(`/at/w/${session}?app=pi.coding.app`);
      await see(isShown);
      await shot("screenshot");
      const note = `document.querySelector("[data-genui-screenshot] [aria-label='1. The start']")`;
      assert.equal(await page.browser.evaluate(partsAt(note)), "Screenshot > Note “1. The start”");
      await press("[data-genui-screenshot] ol button");
      await see(
        `document.querySelector("[data-genui-screenshot] [aria-label='1. The start']").ariaPressed === "true" && document.body.innerText.includes("Note 1")`,
      );
      await shot("screenshot-picked");
      if (process.env.SHOTS) {
        await page.browser.call("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
        await page.browser.call("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: "light" }] });
        await page.browser.evaluate(`document.querySelector("[data-genui-screenshot]").scrollIntoView({ block: "center" })`);
        await new Promise((done) => setTimeout(done, 500));
        await shot("screenshot-phone");
        await page.browser.call("Emulation.clearDeviceMetricsOverride", {});
      }
      await press("[data-genui-screenshot] [aria-label='2. A point']");
      await see(
        `document.querySelector("[data-genui-screenshot] li:nth-child(2) button").ariaPressed === "true" && document.body.innerText.includes("Note 2")`,
      );

      const larger = `[...document.querySelectorAll("[data-genui-screenshot] button")].find((each) => each.innerText === "Larger")`;
      await see(`${larger} !== undefined`);
      await page.browser.evaluate(`${larger}.click()`);
      await see(`[...document.querySelectorAll("[role=dialog] img")].some((each) => each.naturalWidth === 1680)`);
      await new Promise((done) => setTimeout(done, 500));
      await shot("screenshot-large");
      assert.deepEqual([page.browser.errors, page.server.errors], [[], []]);
    } finally {
      await page.close(context);
      rmSync(app, { recursive: true });
      // Pi Roam's test server keeps a session's files in the real folder.
      if (kept) rmSync(kept, { recursive: true });
    }
  });
});
