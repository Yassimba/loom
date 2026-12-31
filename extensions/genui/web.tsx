import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { CheckRow, ViewAgendaIcon } from "@earendil-works/pi-roam/v1/web";
import { switchesPage } from "@earendil-works/pi-roam/v1/web/harness";
import { type CardCall, entryRenderer, toolCard } from "@earendil-works/pi-roam/v1/web/transcript";
import { CardEntry } from "./card.tsx";
import { registerCharts } from "./chart-view.tsx";
import { genuiExtension, Renderers, rendererKey } from "./contract.web.ts";
import { messages } from "./messages.ts";
import { CardShown, CardsKind, DRAW_TOOL, GuideRead, SWITCHES } from "./own.ts";
import { Screenshot } from "./screenshot.ts";
import { ScreenshotView } from "./screenshot-view.tsx";
import { Legend, Steps } from "./steps.ts";
import { LegendView, StepsView } from "./steps-view.tsx";

const ownRenderers = genuiExtension((genui) => {
  registerCharts(genui);
  genui.registerRenderer(Screenshot, ScreenshotView);
  genui.registerRenderer(Steps, StepsView);
  genui.registerRenderer(Legend, LegendView);
});

export default defineFacet((host, self) => {
  self.contribute(Translations, messages.translations);
  host.serve(Renderers, {
    compose: (table) =>
      new Map(table.flatMap(({ plugin, value }) => value.map((renderer) => [rendererKey(plugin, renderer.component.name), renderer] as const))),
  });
  ownRenderers.setup(host, self);
  entryRenderer(self, CardShown, CardEntry);
  entryRenderer(self, GuideRead, () => null);
  toolCard(self, DRAW_TOOL, {
    describe: ({ args }: CardCall) => ({ kind: "tool", verb: messages.message(args.kind === "object" && args.value.card === undefined ? "planned" : "drew") }),
    running: () => ({ kind: "tool", verb: messages.message("drawing") }),
    summary: (count, place) => ({ message: messages.message("summary", place), count }),
  });
  switchesPage(self, CardsKind, {
    makeRow: CheckRow,
    title: messages.message("title"),
    icon: ViewAgendaIcon,
    switches: SWITCHES,
    note: messages.message("note"),
    hiddenLine: messages.message("hidden"),
    labels: { draw: { label: messages.message("draw") } },
  });
});
