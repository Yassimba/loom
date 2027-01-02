import { arr, int, map, obj, str } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { FAVORITES_MAX, type Memory } from "./models.ts";
import { themePlugin } from "./plugin.ts";

/** A chat marked as unread. Holds the time of its newest answer then, or 0 for none. A newer answer ends the mark: Pi then shows its own. */
export const LeftUnread = themePlugin.mark("left-unread", int({ min: 0 }), 0);

/** The model picker's stars and thinking levels, kept with the person so they are the same on every device. */
export const ModelMemory = themePlugin.preference<Memory>("models", {
  version: 1,
  schema: obj({ favorites: arr(str({ max: 500 }), { max: FAVORITES_MAX }), levels: map(str({ max: 20 })) }),
  default: { favorites: [], levels: {} },
});

/** What the sidebar's filter offers. */
export const Projects = themePlugin.selection("projects", { kinds: [Project], depth: "everything", sort: [{ by: "name", dir: "asc" }] });
