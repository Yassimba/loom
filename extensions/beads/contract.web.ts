import { str } from "@earendil-works/pi-roam/v1";
import { plugin } from "@earendil-works/pi-roam/v1/web";

const web = plugin("yassimba.beads");

/** The beads beside a chat, at one bead or at the list. */
export const BeadsPaneToken = web.sidePart<string | undefined>("pane");
/** The project the page shows; empty for all. */
export const ProjectShown = web.pageSlot("project", { initial: "", stored: { version: 1, schema: str() } });
