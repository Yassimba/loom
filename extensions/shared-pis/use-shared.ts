import { useAction, useHeld, useRegistry } from "@earendil-works/pi-roam/v1/web";
import { HostNeedsSeparateBar } from "@earendil-works/pi-roam/v1/web/chrome";
import { type SharedPi, SharedPis } from "./contract.ts";

const PIS = ["pis"] as const;
const NONE: readonly SharedPi[] = [];

/** The Pis shared with you; `undefined` while they load. None for anyone but this Pi's owner. */
export function useSharedPis(): readonly SharedPi[] | undefined {
  const held = useHeld(SharedPis, {}, PIS);
  return held.kind === "ready" ? held.held.data.pis : held.kind === "loading" ? undefined : NONE;
}

/** What reads a shared session, once it can, and the action it runs through. */
export function useReader() {
  const held = useHeld(SharedPis, {}, PIS);
  const shared = held.kind === "ready" ? held.held : undefined;
  const action = useAction(shared);
  return { read: shared?.plain.read, action };
}

/** Only the desktop apps have a title bar of their own, and only the Mac's is known to take its links. */
export const useInMacApp = () => useRegistry(HostNeedsSeparateBar) === true && navigator.platform.startsWith("Mac");
