import { plugin } from "@earendil-works/pi-roam/v1/web";
import { guide } from "./plugin.ts";
import type { StepId } from "./src/features.ts";

const web = plugin(guide.name);

export type Tab = "start" | "news";
export const TabShown = web.pageSlot<Tab>("tab", { initial: "start" });

/** What the guide helps with now, in the message box of a new chat and then in that chat. */
export type Help = {
  /** Without one, the guide only fills the message box. */
  readonly step: StepId | null;
  /** Text that still has to go into the message box. */
  readonly fill: string;
  readonly startedAt: number;
  /** The chat it continues in, once the first message made one. */
  readonly chat: string | null;
  readonly works: boolean;
};
export const HelpNow = web.pageSlot<Help | null>("help", { initial: null });

/** An update that the owner started in this page. */
export type Update = {
  readonly from: string;
  readonly to: string;
  readonly source: string;
  readonly step: "asked" | "working" | "failed" | "restart";
  readonly why: string;
};
export const UpdateNow = web.pageSlot<Update | null>("update", { initial: null });
