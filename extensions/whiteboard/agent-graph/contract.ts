import { anyOf, attention, touchedWithin } from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { whiteboard } from "../plugin.ts";

export const GraphApp = whiteboard.app("agent-graph");

export const RecentSessions = whiteboard.selection("recent-sessions", {
  kinds: [SessionWorkspace],
  depth: "everything",
  where: anyOf(touchedWithin(12 * 60 * 60_000), attention("working")),
  sort: [{ by: "touchedAt", dir: "desc" }],
});

export const messages = whiteboard.messages(
  { en: { title: "Agent Graph", none: "No agent worked in the last 12 hours", failed: "The sessions could not load. Reload the page." } },
  "agent-graph",
);
