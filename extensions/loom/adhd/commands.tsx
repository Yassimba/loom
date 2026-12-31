import { type FacetSelf, PI_WORKSPACE } from "@earendil-works/pi-roam/v1";
import { MyPreferences } from "@earendil-works/pi-roam/v1/preferences";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { type Command, command, NeurologyIcon, pageHold, useAction, useCommand, useHeld, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { useRoute } from "@earendil-works/pi-roam/v1/web/kit";
import { usePreference } from "@earendil-works/pi-roam/v1/web/preferences";
import { loom } from "../plugin.ts";
import { Always, Mode } from "./contract.ts";
import { messages } from "./messages.ts";

const searchTerms = [messages.message("always")];
const TurnOn: Command = { id: loom.id("adhd-always-on"), title: messages.message("alwaysOn"), searchTerms, icon: NeurologyIcon };
const TurnOff: Command = { id: loom.id("adhd-always-off"), title: messages.message("alwaysOff"), searchTerms, icon: NeurologyIcon };

export function adhdCommands(self: FacetSelf) {
  for (const each of [TurnOn, TurnOff]) command(self, each);
  pageHold(self, Commands);
}

const INFO = ["info"] as const;
const ON = ["on"] as const;
const NOTHING = [] as const;

function Commands() {
  const route = useRoute();
  const shown = useWorkspace(route.kind === "target" || route.kind === "at" ? route.target.workspace : PI_WORKSPACE, INFO);
  const info = shown.kind === "ready" ? shown.held.data.info : undefined;
  const hold = useHeld(Mode, { session: info?.kind === SessionWorkspace.name ? info.workspace : "" }, ON);
  const mode = hold.kind === "ready" ? hold.held : undefined;
  const [always, setAlways] = usePreference(Always);
  const isLoaded = useHeld(MyPreferences, { key: Always.name }, NOTHING).kind === "ready";
  const action = useAction();
  const turnOn = () =>
    action.run(async (ctx) => {
      await setAlways(true, ctx);
      // A chat keeps its own choice, so the preference alone would leave this one off.
      if (mode?.data.on === false) await mode.plain.set({ on: true }, ctx);
    });
  useCommand(TurnOn, isLoaded && !always ? turnOn : undefined);
  useCommand(TurnOff, isLoaded && always ? () => action.run((ctx) => setAlways(false, ctx)) : undefined);
  return null;
}
