import { bool, method, nul, obj, PersonId, Server, str, union } from "@earendil-works/pi-roam/v1";
import { loom } from "../plugin.ts";

/** Whether the chats a person starts have ADHD mode on. */
export const Always = loom.preference("adhd-always", { version: 1, schema: bool(), default: false });

/** ADHD mode in one chat, or for a person in the next one they start (`session: ""`). */
export const Mode = loom.remote("adhd-mode", {
  version: 1,
  params: { session: str({ max: 100 }) },
  hostAddress: () => Server(),
  admission: obj({ person: union([PersonId, nul()]), maySet: bool() }),
  /** `null`: nobody chose, and the chat has not begun: `Always` of whoever begins it decides. */
  state: { on: union([bool(), nul()]) },
  methods: {
    set: method(obj({ on: bool() })),
    /** Settles it for a chat that `starter` began. For the session's worker. */
    begin: method(obj({ starter: PersonId }), bool()),
  },
});
