import { arr, int, method, obj, opt, PersonId, type RequestId, Server, SessionId, type Static, str, viewer } from "@earendil-works/pi-roam/v1";
import { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import type { EntryId } from "@earendil-works/pi-roam/v1/worker";
import { personTags } from "./plugin.ts";
import { TYPED_MAX } from "./typed.ts";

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

export const Tagged = personTags.request("tagged", { ...item, input: obj(message), raisedBy: "people" });

const from = opt(obj({ pi: str({ min: 1, max: 100 }), name: str({ max: NAME_MAX }), by: str({ max: NAME_MAX }) }));
const elsewhere = obj({ ...message, session: SessionId, from });
export const TaggedElsewhere = personTags.request("tagged-elsewhere", {
  ...item,
  input: elsewhere,
  version: 2,
  migrate: { input: (old) => old as Static<typeof elsewhere>, answer: () => ({}) },
});

export const TagsElsewhere = personTags.local("tags-elsewhere", {
  version: 1,
  params: {},
  members: { raise: method(obj({ input: TaggedElsewhere.input, key: str() }), str<RequestId>()) },
});

const Tags = obj({ ...message, by: PersonId, to: arr(PersonId, { max: 100 }), typed: arr(str({ max: TYPED_MAX }), { max: TYPED_MAX }) });
export type Tags = Static<typeof Tags>;

export const TagFeed = personTags.remote("tags", {
  version: 1,
  params: {},
  hostAddress: () => Server(),
  admission: obj({ session: SessionId }),
  methods: { tagged: method(Tags) },
});
