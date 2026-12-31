// The charts that GenUI adds to OpenUI's parts. They use the same extension mechanism as other plugins.
import { arr, bool, described, int, map, num, obj, oneOf, opt, str, unknown } from "@earendil-works/pi-roam/v1";
import { binding, defineComponent } from "./contract.ts";

const rows = described(arr(map(unknown()), { min: 1 }), "[{field: value}]");
const picked = opt(binding(unknown()));
const unit = opt(str());
const items = arr(obj({ name: str(), value: opt(num()), parent: opt(str()) }), { min: 1 });

export const Chart = defineComponent({
  name: "Chart",
  description: "Compare, follow over time, or show shares",
  parameters: obj({
    type: oneOf("bar", "line", "area", "pie", "donut", "scatter"),
    rows,
    x: described(str(), "field with the category or date, for scatter a number"),
    series: described(arr(str(), { min: 1 }), "fields with numbers, pie and donut use the first"),
    picked: opt(binding(described(unknown(), "x of what was clicked"))),
    unit,
    stacked: opt(bool()),
    horizontal: opt(described(bool(), "bars with long names")),
    lines: opt(described(arr(str()), "series to draw as lines over the bars")),
    right: opt(described(arr(str()), "series with their own axis on the right")),
    marks: opt(described(arr(obj({ at: num(), label: str() })), "limits or targets")),
    height: opt(int({ min: 80, max: 800 })),
  }),
});

export const Heatmap = defineComponent({
  name: "Heatmap",
  description: "Where two things together are high or low",
  parameters: obj({ rows, x: str(), y: str(), value: described(str(), "x, y, value: fields"), pickedX: picked, pickedY: picked, unit }),
});

export const CalendarHeatmap = defineComponent({
  name: "CalendarHeatmap",
  description: "High and low days in months or a year",
  parameters: obj({ rows, date: described(str(), "field with YYYY-MM-DD"), value: str(), picked, unit }),
});

export const Sankey = defineComponent({
  name: "Sankey",
  description: "How amounts flow from one thing to the next",
  parameters: obj({ links: described(arr(obj({ from: str(), to: str(), value: num({ min: 0 }) }), { min: 1 }), "without loops"), picked, unit }),
});

export const Treemap = defineComponent({
  name: "Treemap",
  description: "What takes up the most, in groups",
  parameters: obj({ items: described(items, "parent = name of its group, a group needs no value"), picked, unit }),
});

export const Sunburst = defineComponent({
  name: "Sunburst",
  description: "Shares inside shares, as rings",
  parameters: obj({ items: described(items, "parent = name of its group, a group needs no value"), picked, unit }),
});

export const Tree = defineComponent({
  name: "Tree",
  description: "What belongs under what",
  parameters: obj({ items: described(items, "parent = name of the one above"), picked }),
});

export const Network = defineComponent({
  name: "Network",
  description: "What is connected to what",
  parameters: obj({
    nodes: arr(obj({ id: str(), label: opt(str()), group: opt(str()) }), { min: 1 }),
    links: arr(obj({ from: str(), to: str(), label: opt(str()) })),
    picked: opt(binding(described(unknown(), "id of the clicked node"))),
    layout: opt(oneOf("force", "circle")),
    arrows: opt(bool()),
  }),
});

export const Gauge = defineComponent({
  name: "Gauge",
  description: "One value against its limit",
  parameters: obj({
    value: num(),
    max: num({ min: 0 }),
    label: opt(str()),
    unit,
    zones: opt(described(arr(obj({ to: num(), color: oneOf("success", "warning", "danger") })), "from low to high")),
  }),
});

export const Radar = defineComponent({
  name: "Radar",
  description: "Compare a few things on many points",
  parameters: obj({
    rows,
    point: described(str(), "field with the name of the point"),
    series: described(arr(str(), { min: 1 }), "a field for each thing"),
    max: opt(num()),
  }),
});

export const Boxplot = defineComponent({
  name: "Boxplot",
  description: "How much values spread, for each group",
  parameters: obj({ rows: described(rows, "one for each measurement"), group: str(), value: described(str(), "group, value: fields"), picked, unit }),
});

export const Funnel = defineComponent({
  name: "Funnel",
  description: "How many are left after each step",
  parameters: obj({ steps: arr(obj({ name: str(), value: num({ min: 0 }) }), { min: 1 }), picked, unit }),
});
