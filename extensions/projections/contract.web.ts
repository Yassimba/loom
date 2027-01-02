import { plugin } from "@earendil-works/pi-roam/v1/web";

/** `now`: the code as it is. The other two compare it with the last commit, or with where the branch started. */
export type Look = "now" | "uncommitted" | "branch" | { readonly before?: string | undefined; readonly after?: string | undefined };
/** What the pane shows, which is also its piece of the address. */
export type Shown = { readonly look: Look; readonly id?: string | undefined };

export const PaneToken = plugin("yassimba.projections").sidePart<Shown | undefined>("pane");
