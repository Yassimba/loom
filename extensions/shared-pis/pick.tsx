import type { FacetSelf, JsonValue, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { ChatBubbleIcon, useRegistry } from "@earendil-works/pi-roam/v1/web";
import { type Found, MentionTypes, mentionType, type SourceProps } from "@earendil-works/pi-roam/v1/web/mentions";
import { useCallback, useEffect, useState } from "react";
import { type SharedSession, SharedSessionMention } from "./contract.ts";
import { messages } from "./messages.ts";
import { matching } from "./shared-session.ts";
import { useSharedPis } from "./use-shared.ts";

export function sharedSessionPage(self: FacetSelf) {
  mentionType(self, SharedSessionMention, {
    title: messages.message("sessions"),
    icon: ChatBubbleIcon,
    source: Source,
    open: ({ session }) => ({ kind: "target", target: { kind: "workspace", workspace: session as WorkspaceId } }),
    describe: () => messages.message("session"),
  });
}

/** Pi exports no constant for this. */
const SKILLS = "pi.prompt.skill";

/** Pi lists groups in the order they answer. This waits for the skills, so they stay on top. */
function Source(props: SourceProps<SharedSession>) {
  const { query, base, report } = props;
  const pis = useSharedPis();
  const Skills = useRegistry(MentionTypes)?.get(SKILLS)?.value.page.source;
  const [answered, setAnswered] = useState<string>();
  const onSkills = useCallback((found: Found<JsonValue>) => {
    if (found.done || found.items.length) setAnswered(found.query);
  }, []);
  const waits = base && (!pis || (Skills !== undefined && answered !== query));
  useEffect(() => {
    // The list also asks for each workspace mentioned in the message. Shared sessions belong to none.
    const found = base && pis && !waits ? matching(pis, query) : [];
    const items = found.map(({ at, name, hint, score }) => ({ key: `${at.pi}:${at.session}`, subject: at, label: name, hint, score }));
    report({ query, items, done: !waits });
  }, [query, base, pis, waits, report]);
  return base && Skills ? <Skills {...props} report={onSkills} /> : null;
}
