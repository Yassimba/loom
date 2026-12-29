import type { contribute } from "@earendil-works/pi-roam/v1";
import { ChatBubbleIcon, type Command, useCommand, useMe } from "@earendil-works/pi-roam/v1/web";
import { HostNeedsSeparateBar } from "@earendil-works/pi-roam/v1/web/chrome";
import { CommandGroup, CommandItem, useCommandMenuQuery } from "@earendil-works/pi-roam/v1/web/commands";
import { mentionType, type SourceProps } from "@earendil-works/pi-roam/v1/web/mentions";
import { useEffect } from "react";
import { type SharedSession, SharedSessionMention } from "./contract.ts";
import { messages } from "./messages.ts";
import { sharedPis as plugin } from "./plugin.ts";
import { matching } from "./shared-session.ts";
import { inMacApp, openShared, useInMacApp, useSharedPis } from "./use-shared.ts";

/** Shared sessions in the composer's `@` list. */
export function sharedSessionPage(self: Parameters<Parameters<typeof contribute>[2]>[0]) {
  const separateBar = self.registry(HostNeedsSeparateBar);
  mentionType(self, SharedSessionMention, {
    title: messages.message("sessions"),
    icon: ChatBubbleIcon,
    source: Source,
    // Pi has no way to say "outside this Pi", so this opens the session itself instead of a pane.
    open: (at) => ({ kind: "side", show: () => openShared(at, inMacApp(separateBar.value)) }),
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

export const OpenShared: Command = {
  id: plugin.id("open"),
  title: messages.message("open"),
  icon: ChatBubbleIcon,
  forQuery: { title: (query) => messages.message("openFor", query), placeholder: messages.message("find") },
};

export function OpenSharedHold() {
  const me = useMe();
  useCommand(OpenShared, me?.kind === "person" && me.owner ? () => ({ page: <OpenSharedPage /> }) : undefined);
  return null;
}

function OpenSharedPage() {
  const query = useCommandMenuQuery();
  const pis = useSharedPis();
  const app = useInMacApp();
  if (!pis) return null;
  return (
    <CommandGroup title={messages.message("sessions")}>
      {matching(pis, query).map(({ at, name, hint }) => (
        <CommandItem key={`${at.pi}:${at.session}`} icon={ChatBubbleIcon} title={name} hint={hint} onPick={() => openShared(at, app)} />
      ))}
    </CommandGroup>
  );
}
