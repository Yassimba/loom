import { defineFacet, type SessionId, Translations } from "@earendil-works/pi-roam/v1";
import { thingMentionType } from "@earendil-works/pi-roam/v1/mentions";
import { CalendarMonthIcon, thingPage, useMessages } from "@earendil-works/pi-roam/v1/web";
import { CodingRailRows, CodingRailSections } from "@earendil-works/pi-roam/v1/web/coding";
import { thingMention } from "@earendil-works/pi-roam/v1/web/mentions";
import { entryRenderer, MessageMention, toolCard } from "@earendil-works/pi-roam/v1/web/transcript";
import { READ } from "./automation.tsx";
import { AutomationKind, AutomationView, MANAGE_TOOL, OverviewKind, OverviewView, RunEntry, type RunNote, SET_TOOL } from "./contract.ts";
import { messages } from "./messages.ts";
import { AutomationPage, Overview, OverviewLink, OwnRow, overviewRoute } from "./overview.tsx";
import { automations as plugin } from "./plugin.ts";

export default defineFacet((_host, self) => {
  self.contribute(Translations, messages.translations);
  self.contribute(CodingRailSections, [{ slot: "header", part: plugin.id("all"), order: 3, component: OverviewLink }]);
  self.contribute(CodingRailRows, [{ kind: OverviewKind.name, icon: OwnRow }]);
  thingPage(self, OverviewKind, {
    title: messages.message("all"),
    icon: CalendarMonthIcon,
    views: [{ id: OverviewView, title: messages.message("all"), area: "main", component: Overview, route: overviewRoute }],
    face: { share: false, manage: [] },
  });
  thingPage(self, AutomationKind, {
    title: messages.message("kind"),
    icon: CalendarMonthIcon,
    views: [{ id: AutomationView, title: messages.message("kind"), area: "main", component: AutomationPage, read: READ }],
  });
  // Also what makes its name in the chat a link.
  thingMention(self, AutomationKind, { title: messages.message("kind"), icon: CalendarMonthIcon });
  toolCard(self, SET_TOOL, {
    describe: () => ({ kind: "edit", verb: messages.message("set") }),
    running: () => ({ kind: "edit", verb: messages.message("setting") }),
    summary: (count, place) => ({ message: messages.message("setTimes", count, place), count }),
  });
  toolCard(self, MANAGE_TOOL, {
    describe: () => ({ kind: "edit", verb: messages.message("managed") }),
    running: () => ({ kind: "edit", verb: messages.message("managing") }),
    summary: (count, place) => ({ message: messages.message("managedTimes", count, place), count }),
  });
  entryRenderer(self, RunEntry, ({ entry, session }) => <Started note={entry.data} session={session} />);
});

/** In the chat: the automation, and why it started. The task itself is on its page. */
function Started({ note, session }: { readonly note: RunNote; readonly session: SessionId }) {
  const { t } = useMessages(messages);
  const why = { schedule: "", webhook: t("ranWebhook"), hand: t("ranHand"), example: t("ranExample") }[note.from];
  return (
    <p style={{ margin: 0 }}>
      <MessageMention label={note.name} subject={{ workspace: session, thing: note.automation }} type={thingMentionType(AutomationKind).name} /> {why}
    </p>
  );
}
