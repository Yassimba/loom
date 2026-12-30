import { arr, int, method, obj, opt, PersonId, type RequestId, Server, SessionId, type Static, str, viewer } from "@earendil-works/pi-roam/v1";
import { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import type { EntryId } from "@earendil-works/pi-roam/v1/worker";
import { personTags } from "./plugin.ts";

/** The most of a message an Inbox item shows. */
export const TEXT_MAX = 200;
export const NAME_MAX = 200;

export const message = { conversation: ConversationKey, entry: int<EntryId>({ min: 1 }), text: str({ min: 1, max: TEXT_MAX }) };
const item = {
  version: 1,
  answer: obj({}),
  answeredBy: { atLeast: viewer },
  lasts: 30 * 86_400_000,
  title: "Tagged you",
  describe: ({ text }: { text: string }) => text,
} as const;

/** The Inbox item of someone a message tags. The session is the place it is raised at; the message's author raises it. */
export const Tagged = personTags.request("tagged", { ...item, input: obj(message), raisedBy: "people" });

/** What this Pi can't look up of a session on another: that Pi's id, the session's name, and who tagged. */
const from = opt(obj({ pi: str({ min: 1, max: 100 }), name: str({ max: NAME_MAX }), by: str({ max: NAME_MAX }) }));
const elsewhere = obj({ ...message, session: SessionId, from });
/** The same for a session on another Pi, which is no place here. Shared sessions raises it. */
export const TaggedElsewhere = personTags.request("tagged-elsewhere", {
  ...item,
  input: elsewhere,
  version: 2,
  // Version 1 had no `from`.
  migrate: { input: (old) => old as Static<typeof elsewhere>, answer: () => ({}) },
});

/**
 * Puts a tag from a session on another Pi in the owner's Inbox, for server code of this Pi. `key` finds one raised
 * before, whatever became of it. While this plugin is off nobody serves it, and whoever asks for it waits.
 */
export const TagsElsewhere = personTags.local("tags-elsewhere", {
  version: 1,
  params: {},
  members: { raise: method(obj({ input: TaggedElsewhere.input, key: str() }), str<RequestId>()) },
});

const Tags = obj({ ...message, by: PersonId, to: arr(PersonId, { min: 1, max: 100 }) });
/** A message of person `by` that tags the people `to`. */
export type Tags = Static<typeof Tags>;

/** Where a session's worker reports the tags in its own messages. */
export const TagFeed = personTags.remote("tags", {
  version: 1,
  params: {},
  hostAddress: () => Server(),
  admission: obj({ session: SessionId }),
  methods: { tagged: method(Tags) },
});
