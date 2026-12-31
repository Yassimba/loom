import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { branchesOf, calendarHeatmap, chart, heatmap, type Look, nameOf, spreadOf } from "../chart-options.ts";

const look: Look = { text: "#000", muted: "#111", line: "#222", surface: "#333", font: "x" };
type Series = { readonly data: readonly { readonly value: unknown; readonly itemStyle?: { readonly opacity?: number } }[] };
const seriesOf = (option: object) => (option as { series: Series[] }).series;

describe("a chart", () => {
  it("fades what is not picked, and nothing without a pick", () => {
    const rows = [
      { day: 1, n: 3 },
      { day: 2, n: 0 },
    ];
    const opacities = (picked?: unknown) =>
      seriesOf(chart({ type: "bar", rows, x: "day", series: ["n"], picked }, look).option)[0]!.data.map((item) => item.itemStyle?.opacity ?? 1);
    assert.deepEqual(opacities(2), [0.3, 1]);
    assert.deepEqual(opacities(), [1, 1]);
  });

  it("leaves a gap where a number is missing, and keeps a 0", () => {
    const rows = [
      { x: "a", y: 1, n: 0 },
      { x: "b", y: 1 },
      { x: "c", y: 1, n: "" },
    ];
    const [line] = seriesOf(chart({ type: "line", rows, x: "x", series: ["n"] }, look).option);
    assert.deepEqual(
      line!.data.map(({ value }) => value),
      [0, null, null],
    );
    assert.equal(seriesOf(heatmap({ rows, x: "x", y: "y", value: "n" }, look).option)[0]!.data.length, 1);
  });
});

describe("a calendar of a few months", () => {
  it("shows those months whole", () => {
    const rows = [
      { d: "2026-12-05", n: 2 },
      { d: "2026-11-03", n: 4 },
    ];
    const { option } = calendarHeatmap({ rows, date: "d", value: "n" }, look);
    assert.deepEqual((option as { calendar: { range: unknown }[] }).calendar[0]?.range, ["2026-11-01", "2026-12-31"]);
  });
});

describe("items with a parent", () => {
  it("become branches, also when the parent is not an item", () => {
    const [app, lone] = branchesOf([{ name: "code", parent: "app", value: 2 }, { name: "app" }, { name: "lone", parent: "gone", value: 1 }]);
    assert.deepEqual([app!.name, app!.children?.map(({ name }) => name), lone!.name], ["app", ["code"], "lone"]);
  });

  it("are refused when they go round", () => {
    const round = [
      { name: "a", parent: "b" },
      { name: "b", parent: "a" },
      { name: "c", value: 1 },
    ];
    assert.throws(() => branchesOf(round), /own parent/);
  });

  it("stay lit above and below the picked one", () => {
    const [app, other] = branchesOf([{ name: "app" }, { name: "code", parent: "app" }, { name: "text", parent: "app" }, { name: "other" }], "code");
    assert.deepEqual(
      [app, ...app!.children!, other].map((branch) => branch!.itemStyle?.opacity ?? 1),
      [1, 1, 0.3, 0.3],
    );
  });
});

describe("the spread of values", () => {
  it("sets apart what lies far outside the middle half", () => {
    assert.deepEqual(spreadOf([1, 2, 3, 4, 5, 100]), { box: [1, 2.25, 3.5, 4.75, 5], outside: [100] });
    assert.deepEqual(spreadOf([7]), { box: [7, 7, 7, 7, 7], outside: [] });
  });
});

it("names what the pointer is on in a chart", () => {
  const names = [
    { componentType: "series", name: "Tue", seriesName: "trips", value: 8 },
    { componentType: "series", name: "Cats", seriesName: "\0series\0", value: 3 },
    { componentType: "series", name: "a > b", value: 5, dataType: "edge", data: { source: "a", target: "b" } },
    { componentType: "series", name: "A", seriesName: "\0series\0", value: [1, 2, 3, 4, 5] },
    { componentType: "series", seriesType: "radar", name: "b", value: [4, 2, 9] },
    { componentType: "series", dataType: "edge", data: { source: "n1", target: "n2", named: "Web → Database (HTTP)" } },
    { componentType: "legend", value: "trips" },
    { componentType: "xAxis", value: "Mon" },
    { componentType: "yAxis", name: "seats" },
  ].map(nameOf);
  assert.deepEqual(names, ["Tue, trips: 8", "Cats: 3", "a → b: 5", "A", "b", "Web → Database (HTTP)", "Legend “trips”", "Axis “Mon”", "Axis “seats”"]);
});
