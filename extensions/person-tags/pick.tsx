import { collect, type FacetSelf } from "@earendil-works/pi-roam/v1";
import { ChatBubbleIcon } from "@earendil-works/pi-roam/v1/web";
import { type MentionTypeEntry, type MentionTypePage, MentionTypes, type SourceProps } from "@earendil-works/pi-roam/v1/web/mentions";
import { useEffect } from "react";
import { useTags } from "./follow.ts";
import { type TaggedSession, TaggedSessionMention, taggedItems } from "./mention.ts";
import { messages } from "./messages.ts";
import styles from "./pick.module.css";

export function taggedSessionPage(self: FacetSelf) {
  const page: MentionTypePage<TaggedSession> = {
    title: messages.message("sessions"),
    icon: TaggedIcon,
    source: Source,
    open: ({ session }) => ({ kind: "target", target: { kind: "workspace", workspace: session } }),
    describe: () => messages.message("session"),
  };
  // Not `mentionType`: it puts a plugin below Pi's groups. "people" is the first group.
  collect(self, MentionTypes, [{ type: TaggedSessionMention, page, group: "people" } as unknown as MentionTypeEntry]);
}

const TaggedIcon = () => (
  <span className={styles.icon}>
    <ChatBubbleIcon />
  </span>
);

function Source({ query, base, purpose, where, report }: SourceProps<TaggedSession>) {
  const tags = useTags();
  useEffect(() => {
    const items = base && purpose === "insert" ? taggedItems(tags, query, where.session) : [];
    report({ query, items, done: true });
  }, [tags, query, base, purpose, where.session, report]);
  return null;
}
