import { bool } from "@earendil-works/pi-roam/v1";
import { plugin } from "@earendil-works/pi-roam/v1/web";
import { whiteboard } from "./plugin.ts";

/** Whether this person sees sessions as robots. Applies to all boards, and only to them. */
export const Workers = plugin(whiteboard.name).pageSlot<boolean>("workers", { initial: false, stored: { version: 1, schema: bool() } });
export const BOARDS = "all";
