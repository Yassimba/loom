import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { arr, obj, opt, str } from "@earendil-works/pi-roam/v1";
import { catalogOf } from "../catalog.ts";
import { checkCard } from "../check-card.ts";
import { binding, defineComponent, stepFields } from "../contract.ts";
import { loadKey } from "../schema.ts";
import { signatureOf } from "../signature.ts";
import { Legend, Steps } from "../steps.ts";

const DrawingOf = defineComponent({
  name: "DrawingOf",
  description: "A drawing that follows the steps",
  parameters: obj({ sheet: str(), steps: arr(obj({ ...stepFields, test: opt(str()) })), picked: opt(binding(str())) }),
  viewData: obj({ lines: str() }),
  loadsFrom: ["sheet", "steps"],
});
const components = [Steps, Legend, DrawingOf].map((component) => ({ component }));
const catalog = catalogOf([{ plugin: "test.steps", version: 1, value: { title: "Test", components } }], ({ message }) => assert.fail(message));
const story = (steps: string) =>
  checkCard(`root = Col([Steps(steps, $step), DrawingOf("a", steps, $picked), Legend(steps, $step)])\nsteps = ${steps}\n$step = 0\n$picked = ""`, catalog);

describe("steps", () => {
  it("are one list that each part of the card reads, also with a field that only one of them knows", () => {
    assert.deepEqual(
      story(
        `[{title: "Normal"}, {title: "It fails", text: "Nothing works", test: "x", marks: [{ids: ["a", "b"], color: "red", label: "Failed"}], notes: [{at: "a", title: "Here"}], arrows: [{from: "a", to: "b"}], planned: [{from: "a", to: "b", label: "New"}]}]`,
      ),
      [],
    );
  });

  for (const [what, steps, problem] of [
    ["no steps", "[]", /Steps: .*steps/],
    ["a step with no title", '[{text: "Hm"}]', /title/],
    ["a colour that no drawing knows", '[{title: "A", marks: [{ids: ["a"], color: "pink", label: "Odd"}]}]', /color/],
  ] as const)
    it(`are refused with ${what}`, () => assert.match(story(steps).join("\n"), problem));

  it("tell the agent what a step can hold", () => {
    assert.match(
      signatureOf(Steps),
      /^Steps\(\[steps\]:\[\{title, text\?, marks\?: \[\{ids: \[\], color: red\|amber\|green\|blue\|purple\|grey, label\}\], .*\$step, look\?:tabs\|player\|list\)/,
    );
  });
});

describe("a component with loadsFrom", () => {
  const given = { sheet: "a", steps: [], picked: "" };

  it("loads again only when one of those changes", () => {
    assert.equal(loadKey(DrawingOf, given), loadKey(DrawingOf, { ...given, picked: "b" }));
    assert.notEqual(loadKey(DrawingOf, given), loadKey(DrawingOf, { ...given, sheet: "b" }));
  });

  it("loads again with every change when it does not say", () => {
    const { loadsFrom: _, ...plain } = DrawingOf;
    assert.notEqual(loadKey(plain, given), loadKey(plain, { ...given, picked: "b" }));
  });

  it("is refused when it names a parameter that it does not have", () => {
    assert.throws(() => defineComponent({ ...DrawingOf, loadsFrom: ["shet"] }), /shet/);
  });
});
