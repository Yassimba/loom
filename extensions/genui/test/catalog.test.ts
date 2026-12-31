import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { arr, bool, described, num, obj, oneOf, opt, str } from "@earendil-works/pi-roam/v1";
import { catalogOf } from "../catalog.ts";
import { checkCard } from "../check-card.ts";
import { binding, defineComponent } from "../contract.ts";
import type { Extension } from "../contract.worker.ts";
import { instructions, usedFrom } from "../draw-tool.ts";
import { askedParts, guideFor, PART_NAMES } from "../guide.ts";
import { signatureOf } from "../signature.ts";
import { CablePicker, Level, Outage } from "./gauge/components.ts";

const quiet = ({ message }: { message: string }) => assert.fail(message);
const NONE = { any: false, parts: new Set<string>() };
const grid: Extension = {
  title: "Test grid",
  guidance: "Get IDs with grid_search first.",
  components: [Level, CablePicker, Outage].map((component) => ({ component })),
};
const withGrid = catalogOf([{ plugin: "test.gauge", version: 1, value: grid }], quiet);
const card = (...lines: string[]) => ["root = Col([it])", ...lines].join("\n");

describe("what the agent reads", () => {
  it("names the components of a plugin in every chat, with what each answers", () => {
    const text = instructions(withGrid);
    assert.match(text, /Parts from Test grid\. Get IDs with grid_search first\.\n- Level: How full something is, against its limit\n/);
    assert.ok(!instructions(catalogOf([], quiet)).includes("Parts from"));
  });

  it("never learns of view data", () => {
    const everything = [instructions(withGrid), guideFor(["Level", "CablePicker", "Outage"], NONE, withGrid)].join("\n");
    assert.ok(!everything.includes("closeAt"));
  });

  it("writes a signature that follows the parameters", () => {
    assert.equal(signatureOf(Level), "Level(label, percent:number, tone?:calm|alarm)");
    assert.equal(signatureOf(CablePicker), "CablePicker($cable)");
    const Plan = defineComponent({
      name: "Plan",
      description: "A plan",
      parameters: obj({ steps: arr(obj({ name: str(), done: opt(bool()) })), days: described(num(), "from today"), tags: opt(arr(str())) }),
    });
    assert.equal(signatureOf(Plan), "Plan([steps]:[{name, done?: boolean}], days:number, [tags]?) days: from today");
  });

  it("gets the basics once, and each part once", () => {
    const first = guideFor(["Table", "Level"], NONE, withGrid);
    assert.match(first, /^card is openui-lang[\s\S]*\nTable\([\s\S]*\nLevel\(/);
    assert.equal(guideFor(["Table", "Badge"], { any: true, parts: new Set(["Table"]) }, withGrid).split("\n").length, 1);
  });

  it("can ask again for a part of a plugin, which may have changed since", () => {
    const read = { any: true, parts: new Set(["Level", "Table"]) };
    assert.equal(guideFor(["Level", "Table"], read, withGrid), signatureOf(Level));
  });

  it("is told which parts do not exist", () => {
    assert.deepEqual(askedParts(["Col", "Svg", "Outage", "HtmlView"], withGrid), { parts: ["Drawing", "Outage"], unknown: ["HtmlView"] });
    assert.deepEqual(askedParts(["Outage"], catalogOf([], quiet)).unknown, ["Outage"]);
  });

  it("reads of no part that OpenUI doesn't have", () => {
    const drawings = new Set(["Drawing"]);
    for (const name of PART_NAMES.filter((name) => !drawings.has(name)))
      assert.ok(!checkCard(`root = Col([${name}()])`, withGrid).some((problem) => /unknown/i.test(problem)), name);
  });
});

describe("a card", () => {
  it("may mix the parts of a plugin with OpenUI's own", () => {
    assert.deepEqual(checkCard('root = Col([Title("Grid"), CablePicker($cable), Outage($cable), Level("Load", 80, "alarm")])\n$cable = ""', withGrid), []);
  });

  for (const [what, lines, problem] of [
    ["a part that no plugin has", ["it = Meter(3)"], /Meter/],
    ["a parameter that is missing", ['it = Level("Load")'], /percent/],
    ["a parameter of another type", ['it = Level("Load", "much")'], /percent/],
    ["a name with no line", ["it = Card([other])"], /other is used but has no other = line/],
    ["an edit that changes nothing", ["$items = []", 'it = Button("Add", @Append($items, 1))'], /Append alone changes nothing/],
    ["a parameter that its plugin would refuse", ['it = Level("Load", 80, "loud")'], /tone.*calm/],
    ["a number past its limit", ['it = Level("Load", -1)'], /Level: .*percent/],
    ["an empty text where one is needed", ['it = Level("", 5)'], /label is empty/],
    ["a query, which gets nothing", ["it = Text(q.a)", 'q = Query("list", {}, {a: "1"})'], /Query gets nothing here/],
    [
      "lines that name each other into millions",
      Array.from({ length: 30 }, (_, at) => `${at ? `a${at}` : "it"} = Col([a${at + 1}, a${at + 1}])`).concat('a30 = Text("x")'),
      /Too big or too deep/,
    ],
    [
      "parts in parts without end",
      Array.from({ length: 600 }, (_, at) => `${at ? `a${at}` : "it"} = Col([a${at + 1}])`).concat('a600 = Text("x")'),
      /Too big or too deep/,
    ],
    [
      "an input on a field of a row, which it can't write",
      ['$rows = [{id: "1", on: false}]', 'it = Col(@Each($rows, "x", Checkbox(x.on, "Tick")))'],
      /Checkbox: checked can't write to an expression/,
    ],
    ["an input on a field of one item", ['$rows = [{city: ""}]', "it = Input($rows[0].city)"], /Input: value can't write/],
    ["a plugin's input on a field of a row", ['$rows = [{cable: ""}]', 'it = Col(@Each($rows, "x", CablePicker(x.cable)))'], /CablePicker: cable can't write/],
    ["an open bracket", ['it = Level("Load", 80'], /Cut off/],
  ] as const)
    it(`is refused with ${what}`, () => assert.match(checkCard(card(...lines), withGrid).join("\n"), problem));

  it("may have inputs that write to a $variable, also in a list, and inputs with only a start value", () => {
    const lines = ["$on = false", 'it = Col(@Each([1, 2], "x", Checkbox($on, "Row " + x)))', 'plain = Form([Checkbox(false, "Sure"), Input(null, "Name")])'];
    assert.deepEqual(checkCard(["root = Col([it, plain])", ...lines].join("\n"), withGrid), []);
  });

  it("may be as big as people read", () => {
    const rows = Array.from({ length: 300 }, (_, at) => `["Row ${at}", ${at}, Badge("ok")]`);
    assert.deepEqual(checkCard(`root = Col([Table(["Name", "Size", "State"], [${rows.join(", ")}])])`, withGrid), []);
  });

  it("keeps whose its parts are, however they are written", () => {
    const from = { plugin: "test.gauge", title: "Test grid" };
    assert.deepEqual(usedFrom('root = Col([Outage ("a"), Title("x")])\n# it"s\ng = Level("a", 1)', withGrid), { Level: from, Outage: from });
  });
});

describe("two plugins with one name", () => {
  it("keeps the first and reports the second, also for a name of OpenUI", () => {
    const reports: string[] = [];
    const Table = defineComponent({ name: "Table", description: "Another table", parameters: obj({ rows: num() }) });
    const named = (name: string) => ({ component: { ...Table, name } });
    const other: Extension = { title: "Other", components: [{ component: Level }, { component: Table }, ...["Drawing", "Pick", "Query"].map(named)] };
    const both = catalogOf(
      [
        { plugin: "test.gauge", version: 1, value: grid },
        { plugin: "test.other", version: 1, value: other },
      ],
      ({ message }) => reports.push(message),
    );
    assert.equal(both.entries.get("Level")?.from.title, "Test grid");
    assert.deepEqual(reports, [
      "component_exists: Level is already registered by test.gauge. Choose another name.",
      ...["Table", "Drawing", "Pick", "Query"].map((name) => `component_exists: ${name} is already registered by GenUI itself. Choose another name.`),
    ]);
    assert.ok(!instructions(both).includes("Parts from Other"));
  });
});

describe("defining a component", () => {
  const good = { name: "Good", description: "Fine", parameters: obj({ a: str() }) };
  it("refuses what the agent could not use", () => {
    assert.throws(() => defineComponent({ ...good, name: "gauge" }), /Start with a capital/);
    assert.throws(() => defineComponent({ ...good, description: "x".repeat(161) }), /1 to 160 characters/);
    assert.throws(() => defineComponent({ ...good, parameters: oneOf("a", "b") }), /must be an obj/);
  });
  it("wants a component to do without a choice until there is one", () => {
    assert.throws(() => defineComponent({ ...good, parameters: obj({ a: binding(str()) }) }), /must do without a until someone picks it: opt\(binding/);
  });
});
