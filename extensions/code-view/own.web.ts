import { plugin, type RouteShape } from "@earendil-works/pi-roam/v1/web";
import { SCOPES, type Scope } from "./changes.ts";
import type { Shown } from "./contract.web.ts";
import { codeView } from "./plugin.ts";
import type { Order } from "./src/rank.ts";

export const paneRoute: RouteShape<Shown | undefined> = {
  parse: ([scope, ...names]) => {
    if (scope === undefined) return { value: undefined, inner: [] };
    const known = SCOPES.find((each) => each === scope);
    return known && { value: { scope: known, ...(names.length > 0 && { path: names.join("/") }) }, inner: [] };
  },
  format: (shown) => (shown ? [shown.scope, ...(shown.path?.split("/") ?? [])] : []),
};

const web = plugin(codeView.name);
/** By session: whether the pane should put the cursor in its search field. */
export const Searching = web.pageSlot<boolean>("searching", { initial: false });
/** By session: how the list is sorted, and the orders of the agent that are in use. */
export type Listing = { readonly byName: boolean; readonly orders: Readonly<Partial<Record<Scope, Order>>> };
export const ListingSlot = web.pageSlot<Listing>("listing", { initial: { byName: false, orders: {} } });
/** By session: how a diff is shown. Until someone chooses: symbols on a small screen, where a long diff is hard to read. */
export const ViewSlot = web.pageSlot<"symbols" | "lines" | "">("view", { initial: "" });
/** By session and file: what someone typed and did not save. `was`: the file they started from. */
export type Draft = { readonly was: string; readonly text: string };
export const DraftSlot = web.pageSlot<Draft | null>("draft", { initial: null });
