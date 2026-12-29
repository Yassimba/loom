import { contribute, type FacetHost, isLoopback, type PiRoamPrincipal, RequestInbox } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import { homePath, navigate } from "@earendil-works/pi-roam/v1/web";
import { Tagged } from "./contract.ts";
import { personTags } from "./plugin.ts";

/** Whether this page may still ask to show notifications. A page on the Mac that Roam runs on needs none: the server shows them. */
export const canOffer = () => canNotify() && Notification.permission === "default";

// shortcut: Android's browsers show notifications from a service worker only, and Roam's own shows none.
const canNotify = () => "Notification" in window && !/Android/.test(navigator.userAgent) && !onServerMac();
const onServerMac = () => /^Mac/.test(navigator.platform) && isLoopback(new URL(location.href));

/** Shows a notification for each tag that reaches this person's Inbox while Roam is open here. */
export function notifyTags(host: FacetHost<PiRoamPrincipal>) {
  contribute(host, personTags.id("tag-notifications"), (self) => {
    if (!canNotify()) return;
    const inbox = self.get(RequestInbox, {});
    let newest: string | undefined;
    // Roam runs this again when the connection drops halfway, so `newest` moves only after a read.
    self.on(inbox.revision, async (_revision, ctx) => {
      const { rows } = await inbox.actionablePage({ limit: 20 }, ctx);
      const before = newest;
      // Request ids sort by time. An answered item leaves the list, so the first row can be an older one.
      newest = [before ?? "", rows[0]?.request ?? ""].sort()[1];
      // What waited before this page opened shows in the badge only.
      if (before === undefined || Notification.permission !== "granted") return;
      for (const { type, request, asker, description } of rows) {
        if (type !== Tagged.name || request <= before) continue;
        // The tag makes tabs that are open side by side share one notification.
        const shown = new Notification(`${asker} tagged you`, { body: description, tag: request });
        shown.onclick = () => {
          window.focus();
          navigate(homePath(["~inbox", request], CodingApp));
        };
      }
    });
  });
}
