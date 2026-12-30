import { contribute, defineFacet, type FacetHost, type PiRoamPrincipal, Translations, until } from "@earendil-works/pi-roam/v1";
import { Components, componentOf, InputRow, PickRow, pageHold, UndoIcon } from "@earendil-works/pi-roam/v1/web";
import { TitleBarView } from "@earendil-works/pi-roam/v1/web/chrome";
import { CodingRailActions, CodingRailSections, RailRowView } from "@earendil-works/pi-roam/v1/web/coding";
import type { ComponentEntry, ComponentToken } from "@earendil-works/pi-roam/v1/web/kit";
import { PaneLayout } from "@earendil-works/pi-roam/v1/web/layout";
import { composerPart, SessionParts, sidePart } from "@earendil-works/pi-roam/v1/web/transcript";
import type { ComponentType } from "react";
import { FootAccount } from "./account.tsx";
import { AppsIcon } from "./apps-icons.tsx";
import { RowArchive } from "./archive.tsx";
import { AppsPane, PhoneLink } from "./area.tsx";
import { AppsBar, Bar, RailToggle } from "./bar.tsx";
import { arrangedList, mounted, RowDrag } from "./drag.tsx";
// The colours first: the layout builds on them.
import "./colors.css";
import "./controls.css";
import "./layout.css";
import "./threads.css";
import { Icons } from "./icons.tsx";
import { Launcher, LauncherDoor } from "./launcher.tsx";
import { withMerge } from "./merge.tsx";
import { messages } from "./messages.ts";
import { themePlugin } from "./plugin.ts";
import { RowSwipe, withSwipe } from "./row-swipe.tsx";
import * as rows from "./rows.tsx";
import { ThreadsTooltips } from "./threads.tsx";
import { TypingFocus } from "./typing.tsx";
import { MarksLink, markActions, withLeftUnread } from "./unread.tsx";

/**
 * The frame's own parts drawn from inside the sidebar: its toggle (in the title bar), the account (at its foot) and the
 * marks its menus set.
 */
function RailChrome() {
  return (
    <>
      <RailToggle />
      <FootAccount />
      <MarksLink />
    </>
  );
}

/** Draws component `token` through `around`, which gets the page's own, read before ours takes its place. */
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
  // Pi's pane layout and its sidebar's rows, drawn by ours.
  standIn(host, "panes", PaneLayout, withMerge);
  standIn(host, "rows", RailRowView, (BuiltIn) => withSwipe(withLeftUnread(BuiltIn)));
  // Two of Pi's shared rows.
  standIn(host, "pick-row", PickRow, rows.withPick);
  pageHold(self, Icons);
  pageHold(self, TypingFocus);
  pageHold(self, ThreadsTooltips);
  // The title bar: the sidebar's toggle at its start, the pinned apps and the right panel's toggle at its end.
  self.contribute(Components, [componentOf(TitleBarView, Bar, { replaces: true }), componentOf(InputRow, rows.InputRow, { replaces: true })]);
  pageHold(self, AppsBar);
  // The launcher, a view of every session's side area (in its "+" menu too); its commands part and the composer's
  // footer part tell the bar of the area they are drawn in, a phone's (a desktop's: merge.tsx). Neither draws anything.
  self.contribute(SessionParts, [
    sidePart({
      token: AppsPane,
      title: messages.message("apps"),
      icon: AppsIcon,
      component: Launcher,
      commands: LauncherDoor,
    }),
  ]);
  composerPart(self, { slot: "footer", part: "yassimba.loom-theme.area", component: PhoneLink });
  // Sections for the rail's model and its life alone: they draw nothing of their own, so they take no room. A refused
  // drop says why at the list's top.
  self.contribute(CodingRailSections, [
    // In the header, as Threads leaves out what is in the body.
    { slot: "header", part: "yassimba.loom-theme.swipe", order: 1000, component: RowSwipe },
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
