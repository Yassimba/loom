import { agentKind, checkValue, contribute, defineFacet, PluginError } from "@earendil-works/pi-roam/v1";
import { admitBySessionAccess, defineExtension, WorkerRuntime } from "@earendil-works/pi-roam/v1/worker";
import { MachineUploads } from "@earendil-works/pi-roam/v1/worker/environments";
import { type CodeModeTool, HarnessPlugins, SessionHarness, switchedTools } from "@earendil-works/pi-roam/v1/worker/harness";
import { catalogOf } from "./catalog.ts";
import * as charts from "./charts.ts";
import { Extensions, genuiExtension } from "./contract.worker.ts";
import { drawTool, instructions } from "./draw-tool.ts";
import { CardsKind, DRAW_TOOL, ViewData } from "./own.ts";
import type { PictureStore } from "./pictures.ts";
import { genui } from "./plugin.ts";
import { Screenshot } from "./screenshot.ts";
import { Legend, Steps } from "./steps.ts";

const GUIDANCE =
  "Charts, and pictures with notes. A click fills $picked, so other parts can follow it. Screenshot→look at the picture first, so that the notes are in the right place.";
const ownParts = genuiExtension({ title: "GenUI", guidance: GUIDANCE }, (genui) => {
  for (const chart of Object.values(charts)) genui.registerComponent(chart as typeof charts.Chart);
  genui.registerComponent(Screenshot);
  genui.registerComponent(Steps);
  genui.registerComponent(Legend);
});

export default defineFacet((host, self) => {
  let catalog = catalogOf([], () => {});
  let store: PictureStore | undefined;
  host.serve(Extensions, {
    compose: (table, { report }) => {
      catalog = catalogOf(table, report);
      return catalog;
    },
  });
  ownParts.setup(host, self);
  contribute(host, genui.id("instructions"), (part) => {
    const extensions = part.registry(Extensions);
    const harness = part.registry(SessionHarness);
    const uploads = part.registry(MachineUploads);
    const runtime = part.registry(WorkerRuntime);
    store = {
      images: () => runtime.value.images,
      place: async (conversation, env, context) => {
        const at = await harness.value?.location(conversation, context);
        if (!at) throw new Error("This chat works on no computer, so it has no pictures");
        const folder = await env.joinPath([await uploads.value.folder(env, context), runtime.value.session], context);
        if (!folder.ok) throw folder.error;
        return { machine: at.machine, folder: folder.value };
      },
    };
    part.contribute(HarnessPlugins, [
      defineExtension({
        name: genui.id("instructions"),
        sections: [
          {
            key: "genui",
            render: ({ agent }) => (agent.callable.some(({ name }) => name === DRAW_TOOL) ? instructions(extensions.value) : undefined),
          },
        ],
      }),
    ]);
  });
  // shortcut: Pi Roam's types don't allow a direct tool here, but its code does. If a new version refuses it, remove `direct`.
  switchedTools(
    self,
    CardsKind,
    [
      drawTool(
        () => catalog,
        () => store,
      ) as unknown as CodeModeTool,
    ],
    {
      name: agentKind(CardsKind.name),
      description: "GenUI: interactive cards drawn in the chat",
    },
  );
  host.serve(
    ViewData,
    (_params, _principal, _admitted, part) => {
      const extensions = part.registry(Extensions);
      const runtime = part.registry(WorkerRuntime);
      return {
        load: async ({ plugin, component: name, parameters }, ctx) => {
          const found = extensions.value.entries.get(name);
          const entry = found?.from.plugin === plugin ? found : undefined;
          const load = entry?.loadViewData;
          const viewData = entry?.component.viewData;
          if (!load || !viewData) throw new PluginError(genui.id("plugin-missing"), `Can't find ${name}. Turn on the plugin ${plugin}, or ask for a new card.`);
          const wrong = checkValue(entry.component.parameters, parameters);
          if (wrong) throw new PluginError(genui.id("parameters-invalid"), `${name}: ${wrong}`);
          const data = await runtime.value.host.root(async (asAgents) => load(parameters, asAgents), ctx);
          const odd = checkValue(viewData, data);
          if (odd) throw new PluginError(genui.id("load-failed"), `loadViewData of ${name} returned data that does not match its viewData: ${odd}`);
          return data;
        },
      };
    },
    { admit: admitBySessionAccess(ViewData) },
  );
});
