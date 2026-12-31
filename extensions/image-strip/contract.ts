import { arr, bytes, type EpochMs, int, method, num, obj, opt, Session, SessionId, type Static, str } from "@earendil-works/pi-roam/v1";
import { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import type { EntryId } from "@earendil-works/pi-roam/v1/worker";
import { imageStrip } from "./plugin.ts";

/** Where an image is: a part of the result of a tool call. `kept`: a script looked at it, and we kept it under this key. */
export const Place = obj({ entry: int<EntryId>({ min: 1 }), message: int({ min: 0 }), part: int({ min: 0 }), kept: opt(str()) });
export type Place = Static<typeof Place>;

export const SeenImage = obj({
  place: Place,
  /** The call that got it, and the entry that call is in. */
  call: str(),
  step: int({ min: 0 }),
  mimeType: str(),
  at: num<EpochMs>(),
  /** The name of its file, if it is one. */
  name: opt(str()),
});
export type SeenImage = Static<typeof SeenImage>;

/** A call or an answer of an agent, under the name that Roam's chat gives it. */
export const Step = obj({ id: str(), entry: int({ min: 0 }), at: num<EpochMs>() });
export type Step = Static<typeof Step>;

export const Found = obj({
  images: arr(SeenImage),
  steps: arr(Step),
  /** The entries of the messages to the agent. Each one starts new work. */
  messages: arr(int({ min: 0 })),
  /** The last entry that was read. */
  last: int({ min: 0 }),
});
export type Found = Static<typeof Found>;

export const SeenImages = imageStrip.remote("seen-images", {
  version: 1,
  params: { session: SessionId },
  hostAddress: ({ session }) => Session({ session }),
  admission: obj({}),
  state: {},
  methods: {
    /** What came after entry `after`. */
    find: method(obj({ conversation: ConversationKey, after: int({ min: 0 }) }), Found),
    load: method(obj({ conversation: ConversationKey, place: Place }), bytes()),
  },
  ticks: { read: { gives: ["find", "load"] } },
});
