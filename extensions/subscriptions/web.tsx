// In the page, for owners: a row of accounts above the sidebar's foot (or a gauge in it), a preference and two commands.
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { type Command, command, DockToRightIcon, pageHold, useAction, useCommand, useMe } from "@earendil-works/pi-roam/v1/web";
import { preferenceView, usePreference } from "@earendil-works/pi-roam/v1/web/preferences";
import { entryRenderer } from "@earendil-works/pi-roam/v1/web/transcript";
import { AccountSwitched, RailPanelPreference } from "./contract.ts";
import { SubscriptionsIcon } from "./icon.tsx";
import { messages } from "./messages.ts";
import { subscriptionsPlugin } from "./plugin.ts";
import { SubscriptionsRows } from "./preferences.tsx";
import { openPreferences } from "./preferences-link.ts";
import { Sidebar } from "./sidebar.tsx";
import { SwitchedNote } from "./switched-note.tsx";
import "./drawn/layout.css";

export const ToggleSidebarSubscriptionsCommand: Command = {
  id: subscriptionsPlugin.id("toggle-sidebar"),
  title: messages.message("commandToggleSidebar"),
  icon: DockToRightIcon,
};

export const OpenSubscriptionsSettingsCommand: Command = {
  id: subscriptionsPlugin.id("open-settings"),
  title: messages.message("commandOpenSettings"),
  icon: SubscriptionsIcon,
};

export default defineFacet((_host, self) => {
  self.contribute(Translations, messages.translations);
  pageHold(self, PageHold);
  command(self, ToggleSidebarSubscriptionsCommand);
  command(self, OpenSubscriptionsSettingsCommand);
  entryRenderer(self, AccountSwitched, SwitchedNote);
  preferenceView(self, {
    preference: RailPanelPreference,
    title: messages.message("railShowLabel"),
    group: messages.message("title"),
    description: messages.message("railShowDescription"),
    component: SubscriptionsRows,
  });
});

function useOwner(): boolean {
  const me = useMe();
  return me?.kind === "person" && me.owner;
}

const PageHold = () => (useOwner() ? <OwnerHold /> : null);

function OwnerHold() {
  const [shown, setShown] = usePreference(RailPanelPreference);
  const action = useAction();
  const toggle = () => void action.run((ctx) => setShown(!shown, ctx));
  useCommand(ToggleSidebarSubscriptionsCommand, toggle);
  useCommand(OpenSubscriptionsSettingsCommand, openPreferences);
  return <Sidebar onToggle={toggle} shown={shown} />;
}
