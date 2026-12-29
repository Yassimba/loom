// A plugin's rows in Your preferences > Preferences: the way there.
import { MeModalRoute } from "@earendil-works/pi-roam/v1/web/chrome";
import { openModalRoute } from "@earendil-works/pi-roam/v1/web/kit";
import { useEffect } from "react";

const PREFERENCES = ["preferences"] as const;
/** The next Preferences to open was opened for this plugin's rows. */
let wanted = false;

export function openPreferences(): void {
  wanted = true;
  openModalRoute(MeModalRoute, PREFERENCES);
}

/** Brings the plugin's first row, `selector`, into view where Preferences was opened for it: others' stand above. */
export function useWantedRow(selector: string): void {
  useEffect(() => {
    if (!wanted) return;
    wanted = false;
    document.querySelector(selector)?.scrollIntoView({ block: "center" });
  }, [selector]);
}
