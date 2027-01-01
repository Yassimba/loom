import { contribute, defineFacet, type FacetHost, type PiRoamPrincipal, Translations, until } from "@earendil-works/pi-roam/v1";
import { Components, componentOf, InputRow, PickRow, pageHold, UndoIcon } from "@earendil-works/pi-roam/v1/web";
import { TitleBarView } from "@earendil-works/pi-roam/v1/web/chrome";
import { CodingRailActions, CodingRailSections, RailRowView } from "@earendil-works/pi-roam/v1/web/coding";
import type { ComponentEntry, ComponentToken } from "@earendil-works/pi-roam/v1/web/kit";
import { PaneLayout } from "@earendil-works/pi-roam/v1/web/layout";
import { ModelPicker } from "@earendil-works/pi-roam/v1/web/providers";
import { composerPart, SessionParts, type SideCommandsProps, sidePart } from "@earendil-works/pi-roam/v1/web/transcript";
import { type ComponentType, useEffect } from "react";
import { FootAccount } from "./account.tsx";
import { AppsIcon } from "./apps-icons.tsx";
import { RowArchive } from "./archive.tsx";
import { AppsPane } from "./area.tsx";
import { AppsBar, BackToChat, Bar, RailToggle } from "./bar.tsx";
import { BarColor } from "./bar-color.tsx";
import { BeadDoor } from "./bead-door.tsx";
import { arrangedList, mounted, RowDrag } from "./drag.tsx";
// In this order: later files override earlier ones.
import "./colors.css";
import "./controls.css";
import "./layout.css";
import "./threads.css";
import "./orb.css";
import "./phone.css";
import { ChatFacts } from "./chat-facts.tsx";
import { ChatMap } from "./chat-map.tsx";
import { trackEdge } from "./edge-swipe.ts";
import { Icons } from "./icons.tsx";
import { InboxGroups } from "./inbox-groups.tsx";
import { Launcher, LauncherDoor } from "./launcher.tsx";
import { withMerge } from "./merge.tsx";
import { messages } from "./messages.ts";
import { withModels } from "./model-picker.tsx";
import { WorkingOrbs } from "./orb.ts";
import { withColor } from "./orb-project.tsx";
import { PagesMenu } from "./pages-menu.tsx";
import { PhoneFoot } from "./phone-foot.tsx";
import { themePlugin } from "./plugin.ts";
import { RailFilter } from "./rail-filter.tsx";
import { RowSwipe, withSwipe } from "./row-swipe.tsx";
import * as rows from "./rows.tsx";
import { repairSidebar } from "./sidebar-repair.ts";
import { withMarks } from "./thread-marks.tsx";
import { ThreadsTooltips } from "./threads.tsx";
import { TypingFocus } from "./typing.tsx";
import { MarksLink, markActions, withLeftUnread } from "./unread.tsx";

function RailChrome() {
  return (
    <>
      <RailToggle />
      <FootAccount />
      <MarksLink />
    </>
  );
}

/** Draws nothing. Every chat on screen has these. */
function AreaDoors(props: SideCommandsProps<undefined>) {
  return (
    <>
      <LauncherDoor {...props} />
      <BeadDoor session={props.session} />
    </>
  );
}

function PhoneGestures() {
  useEffect(trackEdge, []);
  useEffect(() => repairSidebar(), []);
  return null;
}

/** Replaces Pi's component `token` with `around(BuiltIn)`. */
function standIn<Props>(
  host: FacetHost<PiRoamPrincipal>,
  name: string,
  token: ComponentToken<Props>,
  around: (BuiltIn: ComponentType<Props>) => ComponentType<Props>,
): void {
  contribute(host, themePlugin.id(name), (self) => {
    const replacing = self.writable<readonly ComponentEntry[]>([]);
    self.contribute(Components, replacing);
    const components = self.registry(Components);
    self.onLive(async (ctx) => {
      const all = await until(components, (value) => value.has(token.name), ctx);
      const BuiltIn = all.get(token.name)?.value.component as ComponentType<Props> | undefined;
      if (BuiltIn !== undefined) replacing.set([componentOf(token, around(BuiltIn), { replaces: true })]);
    });
  });
}

export default defineFacet((host, self) => {
  standIn(host, "panes", PaneLayout, withMerge);
  standIn(host, "rows", RailRowView, (BuiltIn) => withSwipe(withColor(withMarks(withLeftUnread(BuiltIn)))));
  standIn(host, "pick-row", PickRow, rows.withPick);
  standIn(host, "models", ModelPicker, withModels);
  pageHold(self, Icons);
  pageHold(self, BarColor);
  pageHold(self, PhoneGestures);
  pageHold(self, TypingFocus);
  pageHold(self, WorkingOrbs);
  pageHold(self, ThreadsTooltips);
  self.contribute(Components, [componentOf(TitleBarView, Bar, { replaces: true }), componentOf(InputRow, rows.InputRow, { replaces: true })]);
  pageHold(self, AppsBar);
  pageHold(self, BackToChat);
  self.contribute(SessionParts, [
    sidePart({
      token: AppsPane,
      title: messages.message("apps"),
      icon: AppsIcon,
      component: Launcher,
      commands: AreaDoors,
    }),
  ]);
  composerPart(self, { slot: "footer", part: "yassimba.loom-theme.area", component: PhoneFoot });
  // Pi has no place for a plugin beside the chat. From the message box, this finds the chat above it.
  composerPart(self, { slot: "below", part: "yassimba.loom-theme.map", component: ChatMap });
  // These draw no section of their own. They are here to get the sidebar's model and to live as long as the sidebar.
  self.contribute(CodingRailSections, [
    // In the header, because Threads leaves out body sections.
    { slot: "header", part: "yassimba.loom-theme.swipe", order: 1000, component: RowSwipe },
    { slot: "header", part: "yassimba.loom-theme.groups", order: 1001, component: InboxGroups },
    { slot: "header", part: "yassimba.loom-theme.facts", order: 1002, component: ChatFacts },
    { slot: "header", part: "yassimba.loom-theme.filter", order: 1003, component: RailFilter },
    { slot: "header", part: "yassimba.loom-theme.pages", order: 1004, component: PagesMenu },
    { slot: "body", part: "yassimba.loom-theme.drag", order: 1, component: RowDrag },
    { slot: "body", part: "yassimba.loom-theme.archive", order: 1000, component: RowArchive },
    { slot: "body", part: "yassimba.loom-theme.chrome", order: 1002, component: RailChrome },
  ]);
  self.contribute(CodingRailActions, [
    ...markActions,
    {
      id: "yassimba.loom-theme.reset-order",
      title: messages.message("resetOrder"),
      order: 70,
      icon: UndoIcon,
      appliesTo: (row) => arrangedList(row) !== undefined,
      run: async (row) => {
        const list = arrangedList(row);
        if (list !== undefined) mounted.reset(list);
      },
    },
  ]);
  self.contribute(Translations, messages.translations);
});
