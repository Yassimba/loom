import type { FacetSelf, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { ChatBubbleIcon } from "@earendil-works/pi-roam/v1/web";
import { mentionType, type SourceProps } from "@earendil-works/pi-roam/v1/web/mentions";
import { useEffect } from "react";
import { type SharedSession, SharedSessionMention } from "./contract.ts";
import { messages } from "./messages.ts";
import { matching } from "./shared-session.ts";
import { useSharedPis } from "./use-shared.ts";

/** Shared sessions in the composer's `@` list and in the command menu. */
export function sharedSessionPage(self: FacetSelf) {
  mentionType(self, SharedSessionMention, {
    title: messages.message("sessions"),
    icon: ChatBubbleIcon,
    source: Source,
    open: ({ session }) => ({ kind: "target", target: { kind: "workspace", workspace: session as WorkspaceId } }),
    describe: () => messages.message("session"),
  });
}

function Source({ query, base, report }: SourceProps<SharedSession>) {
  const pis = useSharedPis();
  useEffect(() => {
    // The list asks once for each place a chip adds; these sessions are in none of them.
    const found = base && pis ? matching(pis, query) : [];
    const items = found.map(({ at, name, hint, score }) => ({ key: `${at.pi}:${at.session}`, subject: at, label: name, hint, score }));
    report({ query, items, done: !base || pis !== undefined });
  }, [query, base, pis, report]);
  return null;
}
