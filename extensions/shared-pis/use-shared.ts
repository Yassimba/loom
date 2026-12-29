import { useHeld } from "@earendil-works/pi-roam/v1/web";
import { type SharedPi, SharedPis } from "./contract.ts";

const PIS = ["pis"] as const;
const NONE: readonly SharedPi[] = [];

/** The Pis shared with you; `undefined` while they load. None for anyone but this Pi's owner. */
export function useSharedPis(): readonly SharedPi[] | undefined {
  const held = useHeld(SharedPis, {}, PIS);
  return held.kind === "ready" ? held.held.data.pis : held.kind === "loading" ? undefined : NONE;
}
