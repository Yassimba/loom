import { type FacetSelf, type MessageData, sessionOf } from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { type Command, command, pageHold, useCommand, useMessages } from "@earendil-works/pi-roam/v1/web";
import { CodingRailActions } from "@earendil-works/pi-roam/v1/web/coding";
import { useOpenCommandMenu } from "@earendil-works/pi-roam/v1/web/commands";
import { useRoute } from "@earendil-works/pi-roam/v1/web/kit";
import { type ComponentType, useLayoutEffect } from "react";
import { messages } from "../messages.ts";
import { personTags } from "../plugin.ts";
import { BellIcon, BellOffIcon, BellOnIcon } from "./icons.tsx";
import { useBell } from "./my-bell.ts";
import { usePlaces } from "./my-choices.ts";
import { AllPage, type Mutable, MutePage, PausePage, SoundPage, useSounds } from "./pages.tsx";

const named = (short: string, title: MessageData, icon: ComponentType, ...searchTerms: MessageData[]): Command => ({
  id: personTags.id(short),
  title,
  icon,
  searchTerms,
});
const { message } = messages;
const All: Command = {
  ...named("notifications", message("allCommand"), BellIcon, message("alerts"), message("muteCommand"), message("sound")),
  priority: 1,
};
const Mute = named("mute", message("muteCommand"), BellOffIcon, message("silence"));
const Pause = named("pause", message("pauseCommand"), BellOffIcon, message("doNotDisturb"));
const Sounds = named("sound", message("soundCommand"), BellIcon);
const WhenDone = named("when-done", message("bell"), BellOnIcon);

export function notificationCommands(self: FacetSelf) {
  for (const each of [All, Mute, Pause, Sounds, WhenDone]) command(self, each);
  pageHold(self, Commands);
  self.contribute(CodingRailActions, [
    {
      id: personTags.id("mute-row"),
      title: message("muteCommand"),
      order: 62,
      icon: BellOffIcon,
      appliesTo: ({ kind }) => kind === "workspace",
      run: async (row) => {
        if (row.kind === "workspace") openMute?.({ name: row.name, path: row.path.toReversed() });
      },
    },
  ]);
}

let openMute: ((place: Mutable) => void) | undefined;

function Commands() {
  const { t } = useMessages(messages);
  const route = useRoute();
  const places = usePlaces(route.kind === "target" || route.kind === "at" ? route.target.workspace : undefined);
  const placesBelowPi = places.slice(0, -1).map(({ name }, at) => ({ name, path: places.slice(at).map(({ workspace }) => workspace) }));
  const hasSounds = useSounds() !== undefined;
  useCommand(All, () => ({ page: <AllPage mutable={placesBelowPi} /> }));
  useCommand(Mute, placesBelowPi.length > 0 ? () => ({ page: <MutePage mutable={placesBelowPi} /> }) : undefined);
  useCommand(Pause, () => ({ page: <PausePage /> }));
  useCommand(Sounds, hasSounds ? () => ({ page: <SoundPage /> }) : undefined);

  const chat = places[0]?.kind === SessionWorkspace.name ? places[0].workspace : undefined;
  const bell = useBell(chat && sessionOf(chat));
  useCommand(WhenDone, bell && bell.state !== "on" && bell.state !== "paused" ? bell.ask : undefined);

  const open = useOpenCommandMenu();
  useLayoutEffect(() => {
    openMute = open && ((place) => open({ title: t("muteCommand"), page: <MutePage mutable={[place]} /> }));
    return () => {
      openMute = undefined;
    };
  }, [open, t]);
  return null;
}
