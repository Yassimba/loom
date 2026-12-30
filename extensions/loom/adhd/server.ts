import {
  type Admission,
  allow,
  bool,
  callerKeyOf,
  constant,
  contribute,
  deny,
  type FacetHost,
  forbidden,
  map,
  method,
  nul,
  obj,
  type PersonId,
  type PiRoamPrincipal,
  type SessionId,
  str,
  union,
} from "@earendil-works/pi-roam/v1";
import { MyPreferences, readPreferenceValue } from "@earendil-works/pi-roam/v1/preferences";
import { PersonsRemoved, ServerRuntime, SessionAccess } from "@earendil-works/pi-roam/v1/server";
import { Preferences } from "@earendil-works/pi-roam/v1/server/preferences";
import { SessionRemoved } from "@earendil-works/pi-roam/v1/server/sessions";
import { loom } from "../plugin.ts";
import { Always, Mode } from "./contract.ts";

/** By session, and by person for the next chat they start. */
const Kept = loom.document("adhd-modes", { version: 1, schema: map(bool()), initial: () => ({}), persist: true, checkpointWhen: () => true });

/** Every choice. For the server only: it checks no caller. */
const Modes = loom.local("adhd-modes", {
  version: 1,
  params: {},
  members: {
    all: map(bool()),
    /** `null` forgets it. */
    keep: method(obj({ of: str(), on: union([bool(), nul()]) })),
  },
});

export function serveAdhd(host: FacetHost<PiRoamPrincipal>): void {
  contribute(host, loom.id("adhd-preferences"), (self) => self.contribute(Preferences, [Always]));

  host.serve(Modes, (_params, self) => {
    const kept = self.document(Kept);
    return {
      all: self.derive([kept], ([all]) => all),
      keep: async ({ of, on }, ctx) => {
        await kept.change((draft) => {
          if (on === null) delete draft[of];
          else draft[of] = on;
        }, ctx);
        return null;
      },
    };
  });

  host.serve(
    Mode,
    ({ session }, _principal, { person, maySet }, self) => {
      const modes = self.get(Modes, {});
      const runtime = self.registry(ServerRuntime);
      const of = session || person;
      return {
        on: self.derive([modes.all], ([all]) => (of === null ? null : (all[of] ?? null))),
        set: async ({ on }, ctx) => {
          if (!maySet || of === null) throw forbidden("adhd: you may only read this chat");
          return modes.keep({ of, on }, ctx);
        },
        begin: async ({ starter }, ctx) => {
          if (person !== null) throw forbidden("adhd: a session's worker only");
          const { [session]: chosen, [starter]: next } = modes.all.value;
          if (chosen !== undefined) return chosen;
          const always = (as: PersonId) =>
            runtime.value.host.root(
              async (root) => readPreferenceValue(Always, (await root.get(MyPreferences, { key: Always.name })).current.value),
              ctx,
              // Pi gives a preference to nobody but its person.
              { principal: { kind: "person", person: as, name: "" } },
            );
          const on = next ?? (await always(starter));
          await modes.keep({ of: session, on }, ctx);
          if (next !== undefined) await modes.keep({ of: starter, on: null }, ctx);
          return on;
        },
      };
    },
    {
      admit: ({ session }, principal, self) => {
        if (principal.kind === "worker" && principal.session === session) return constant(allow({ person: null, maySet: false }));
        if (principal.kind !== "person") return constant(deny("adhd: only people and the session itself"));
        const { person } = principal;
        if (!session) return constant(allow({ person, maySet: true }));
        const { answer } = self.get(SessionAccess, { session: session as SessionId, callerKey: callerKeyOf(principal) });
        return self.derive(
          [answer],
          ([given]): Admission<{ person: PersonId; maySet: boolean }> =>
            given?.ticks.includes("read") ? allow({ person, maySet: given.ticks.includes("send") }) : deny("adhd: no access to this session"),
        );
      },
    },
  );

  contribute(host, loom.id("adhd-forget"), (self) => {
    const modes = self.get(Modes, {});
    self.contribute(SessionRemoved, async (session, ctx) => void (await modes.keep({ of: session, on: null }, ctx)));
    self.contribute(PersonsRemoved, async (persons, ctx) => {
      for (const person of persons) await modes.keep({ of: person, on: null }, ctx);
    });
  });
}
