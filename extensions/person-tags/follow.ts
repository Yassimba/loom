import { BACKGROUND_CONTEXT, type Host, type PiRoamPrincipal, withAbortSignal } from "@earendil-works/pi-roam/v1";
import { plugin, useHost, usePageSlot } from "@earendil-works/pi-roam/v1/web";
import { useRoute } from "@earendil-works/pi-roam/v1/web/kit";
import { useEffect, useSyncExternalStore } from "react";
import { finish, followTags, type Tag } from "./inbox.ts";
import { personTags } from "./plugin.ts";

/** A page slot is one for all plugins of the page: Shared sessions reads it too. */
const Tags = plugin(personTags.name).pageSlot<readonly Tag[]>("tags", { initial: [] });

export const useTags = () => usePageSlot(Tags)[0];

/** The sessions with a tag in the person's Inbox. */
export const useTaggedSessions = () => new Set(useTags().map(({ session }) => session));

function onFocusChange(changed: () => void) {
  const stop = new AbortController();
  window.addEventListener("focus", changed, stop);
  window.addEventListener("blur", changed, stop);
  return () => stop.abort();
}

/** Keeps the page's tags as the Inbox has them, and finishes those of the session the person has before them. */
export function FollowTags() {
  const host = useHost() as Host<PiRoamPrincipal>;
  const [tags, setTags] = usePageSlot(Tags);
  const route = useRoute();
  const focused = useSyncExternalStore(onFocusChange, () => document.hasFocus());
  const shown = focused && (route.kind === "target" || route.kind === "at") ? route.target.workspace : undefined;

  useEffect(() => {
    const stop = new AbortController();
    followTags(host, setTags, withAbortSignal(stop.signal, BACKGROUND_CONTEXT)).catch((error) => {
      if (!stop.signal.aborted) console.warn("person-tags: can't read the Inbox", error);
    });
    return () => stop.abort();
  }, [host, setTags]);

  useEffect(() => {
    for (const { request, session } of tags)
      if (session === shown) finish(host, request, BACKGROUND_CONTEXT).catch((error) => console.warn("person-tags: can't finish a tag", error));
  }, [host, tags, shown]);
  return null;
}
