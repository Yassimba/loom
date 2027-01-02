# GenUI

Your agent answers with something you can use: options to pick, a form, a table, a chart or a small calculator.
See [Get answers you can use](https://yassimba.github.io/loom/guides/pi-roam/#get-answers-you-can-use).

The agent never writes code. It writes a card in OpenUI Lang, a small language that can only name components, and
[OpenUI](https://openui.com) draws it.

## Charts

`charts.ts` defines the charts, which [ECharts](https://echarts.apache.org) draws: `Chart` for bars, lines, areas, pies,
donuts and scatter plots, and `Heatmap`, `CalendarHeatmap`, `Sankey`, `Treemap`, `Sunburst`, `Tree`, `Network`, `Gauge`,
`Radar`, `Boxplot` and `Funnel`. `Chart` replaces OpenUI's own.

- They are registered like the components of any other plugin.
- `chart-options.ts` turns their parameters into ECharts' options. The agent never writes those options, because they can
  hold HTML.
- A click on a chart fills its `$picked`, so the rest of the card can follow it. `Gauge` and `Radar` have no `$picked`.
- The page loads ECharts when a card first needs it. For another kind of chart, add its ECharts part to
  `build-echarts.mjs` and run `npm run build -w genui`.

## Pictures with notes

`Screenshot` shows a picture file of the computer that the agent works on: png, jpg, webp or gif, up to 20 MB. The agent
gives each note its place in percent of the picture.

- When the card is drawn, `pictures.ts` copies the picture to the session's uploads folder. The card stays the same if
  the agent's file changes or goes away.
- If a file is missing or is not a picture, the agent hears why and no card shows.
- Each person's page reads the copy with that person's own rights on the computer.
- Pi's viewer shows only a picture, so for **Larger** the page draws the boxes and numbers on a copy.

## Stories in steps

`Steps` lets someone go through a story, such as a normal day, a failure and the fix: as tabs, as a player or as a list.
`Legend` says what the colors and numbered notes of the step on show mean.

A plugin with a drawing can follow the same story, so the agent writes it once:

- Take the steps as `arr(obj({ ...stepFields }))`, and the step on show as `opt(binding(num()))`. Add fields of your own to
  a step if the drawing needs them: `Steps` and `Legend` ignore them.
- Color what `marks` names with `markColors`, put a number at each of `notes`, and draw `arrows` and `planned`.
- The agent gives each part the same list and the same `$step`.

`stepFields` and `markColors` come from `@yassimba/loom/genui`.

## Add your own components

A Pi Roam plugin can add components. The agent can use them as soon as the plugin is on, also in open chats.

1. Add `@yassimba/loom` at an exact version to `dependencies` in your plugin's `package.json`. Pi Roam builds only the
   files that you import into your plugin, not the rest of Loom. A plugin in this repository imports them by path.
2. Add `yassimba.genui` to `requires` in your `plugin.json`.
3. Write the three files below.

`components.ts` defines the component:

```ts
import { obj, str } from "@earendil-works/pi-roam/v1";
import { defineComponent } from "@yassimba/loom/genui";

export const Outage = defineComponent({
  name: "Outage",
  description: "What loses its power when a cable fails, and what to do then",
  parameters: obj({ cable: str() }),
  viewData: obj({ stations: str(), closeAt: str() }),
});
```

`worker.ts` offers it to the agent:

```ts
import { genuiExtension } from "@yassimba/loom/genui/worker";
import { Outage } from "./components.ts";
import { readOutage } from "./grid.ts";

export default genuiExtension({ title: "Power grid", guidance: "For questions about the electricity grid. Get IDs with grid_search first." }, (genui) => {
  genui.registerComponent(Outage, { loadViewData: ({ cable }, ctx) => readOutage(cable, ctx) });
});
```

`web.tsx` draws it with React:

```tsx
import { genuiExtension } from "@yassimba/loom/genui/web";
import { Outage } from "./components.ts";

export default genuiExtension((genui) => {
  genui.registerRenderer(Outage, ({ viewData }) => <p>Close the switch at {viewData.closeAt}</p>);
});
```

If your `worker.ts` or `web.tsx` already does something else, call `genuiExtension(...).setup(host, self)` in it.

### What the agent knows

| It reads                                           | When                              |
| -------------------------------------------------- | --------------------------------- |
| `title`, `guidance`, and each name and description | In every chat, so keep them short |
| The parameters and their `described(...)` text     | When it asks for the component    |
| `viewData`                                         | Never                             |

Put facts that the agent must not get wrong in `viewData`, and show them in your renderer. An agent that never sees the
station can't name the wrong one.

### Rules

- **Say in the description which question the component answers.** The agent chooses by it.
- **Add new parameters last, with `opt(...)`.** Parameters go by order, so any other change breaks cards in old chats.
- **A component stays hidden** until every required parameter has a value, such as a `$variable` that someone must pick.
- **`loadViewData` runs with the rights of the session's agent**, so only people who can write in the chat get the data.
  It runs when a card shows and when a parameter changes. Name the parameters that the data depends on in `loadsFrom`, and
  a click or a step that changes another one loads nothing.
- **To show data that the page already has**, leave out `viewData` and read it in the renderer with Pi's own hooks. The
  renderer gets the card's chat as `session` and `conversation`. Beads does this, so its cards stay up to date.
- **To let someone pick something**, use `opt(binding(str()))` and call `set("cable", id)` in the renderer. Other
  components that use the same `$variable` change too.
- **Elements that people know from a page can be annotated**, such as headings, buttons, links, and the items and cells of
  lists and tables. For these, GenUI sets `data-genui-part` to a name once the pointer is on them.
- **Use a unique name.** If two plugins use one name, the first keeps it and the server log names the second.

`test/gauge/` is a small example plugin.

## Origin

Customized copy of [Cards](https://github.com/IgorWarzocha/howaboua-agent-stuff/tree/main/roam/plugins/cards) 0.1.0 by
Igor Warzocha (Howaboua). It does not follow changes there. Its license is in `LICENSE`. The licenses of OpenUI and its
dependencies are in `vendor/LICENSE`, and ECharts' in `vendor/ECHARTS-LICENSE` and `vendor/ECHARTS-NOTICE`.

Cards draws in a sealed page. GenUI draws on Pi's own page, so that other plugins can add to it. That page blocks the
agent's own HTML and media from the web, so OpenUI's `HtmlView`, `Image` and `YouTube` are left out.
