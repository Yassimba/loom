import { useHeld, useRegistry } from "@earendil-works/pi-roam/v1/web";
import { HostNeedsSeparateBar } from "@earendil-works/pi-roam/v1/web/chrome";
import { type SharedPi, SharedPis, type SharedSession } from "./contract.ts";
import { linkTo } from "./shared-session.ts";

const PIS = ["pis"] as const;
const NONE: readonly SharedPi[] = [];

/** The Pis shared with you; `undefined` while they load. None for anyone but this Pi's owner. */
export function useSharedPis(): readonly SharedPi[] | undefined {
  const held = useHeld(SharedPis, {}, PIS);
  return held.kind === "ready" ? held.held.data.pis : held.kind === "loading" ? undefined : NONE;
}

/** Only the desktop apps have a title bar of their own, and only the Mac's is known to take its links. */
export const inMacApp = (separateBar: boolean | undefined) => separateBar === true && navigator.platform.startsWith("Mac");
export const useInMacApp = () => inMacApp(useRegistry(HostNeedsSeparateBar));

export function openShared(at: SharedSession, app: boolean) {
  const url = linkTo(at, app);
  if (app) location.assign(url);
  else window.open(url, "_blank", "noopener,noreferrer");
}
