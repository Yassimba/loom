import { plugin } from "@earendil-works/pi-roam/v1/web";
import type { Scope } from "./changes.ts";

/** What the pane shows, which is also its piece of the address. Without a path: only the list. */
export type Shown = { readonly scope: Scope; readonly path?: string };

export const PaneToken = plugin("yassimba.code-view").sidePart<Shown | undefined>("pane");
