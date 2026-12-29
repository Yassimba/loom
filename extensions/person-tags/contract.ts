import { arr, int, method, obj, PersonId, Server, SessionId, type Static, str, viewer } from "@earendil-works/pi-roam/v1";
import { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import type { EntryId } from "@earendil-works/pi-roam/v1/worker";
import { personTags } from "./plugin.ts";

/** The most of a message an Inbox item shows. */
export const TEXT_MAX = 200;

const message = { conversation: ConversationKey, entry: int<EntryId>({ min: 1 }), text: str({ min: 1, max: TEXT_MAX }) };

/** The Inbox item of someone a message tags. The session is the place it is raised at; the message's author raises it. */
export const Tagged = personTags.request("tagged", {
  version: 1,
  input: obj(message),
  answer: obj({}),
  raisedBy: "people",
  answeredBy: { atLeast: viewer },
  lasts: 30 * 86_400_000,
  title: "Tagged you",
  describe: ({ text }) => text,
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
