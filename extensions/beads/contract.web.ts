import { oneOf, str } from "@earendil-works/pi-roam/v1";
import { plugin } from "@earendil-works/pi-roam/v1/web";

const web = plugin("yassimba.beads");

export const BeadsPaneToken = web.sidePart<string | undefined>("pane");
export const ProjectShown = web.pageSlot("project", { initial: "", stored: { version: 1, schema: str() } });
export const ViewShown = web.pageSlot("view", { initial: "list", stored: { version: 1, schema: oneOf("list", "board", "graph") } });
