// The worker's side of the pane, for people who may message the agent.
import type { SessionId } from "@earendil-works/pi-roam/v1";
import { useHeld } from "@earendil-works/pi-roam/v1/web";
import { Helper } from "./own.ts";
import { NO_FIELDS } from "./use-read.ts";

/** Undefined while it is loading, and for people who may not. */
export function useHelper(session: SessionId) {
  const helper = useHeld(Helper, { session }, NO_FIELDS);
  return helper.kind === "ready" ? helper.held.can.send : undefined;
}
