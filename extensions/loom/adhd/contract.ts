import { bool, method, nul, obj, PersonId, Server, str, union } from "@earendil-works/pi-roam/v1";
import { loom } from "../plugin.ts";

export const Always = loom.preference("adhd-always", { version: 1, schema: bool(), default: false });

export const Mode = loom.remote("adhd-mode", {
  version: 1,
  params: { session: str({ max: 100 }) },
  hostAddress: () => Server(),
  admission: obj({ person: union([PersonId, nul()]), maySet: bool() }),
  state: { on: union([bool(), nul()]) },
  methods: {
    set: method(obj({ on: bool() })),
    begin: method(obj({ starter: PersonId }), bool()),
  },
});
