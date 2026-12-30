import {
  type Admission,
  allow,
  bool,
  type Ctx,
  callerKeyOf,
  constant,
  contribute,
  deny,
  type FacetHost,
  map,
  obj,
  type PersonId,
  type PiRoamPrincipal,
  type SessionId,
  sleep,
  until,
  Workspace,
} from "@earendil-works/pi-roam/v1";
import { PersonsRemoved, SessionAccess } from "@earendil-works/pi-roam/v1/server";
import { SessionRemoved } from "@earendil-works/pi-roam/v1/server/sessions";
import type { SessionSummary } from "@earendil-works/pi-roam/v1/sessions";
import { personTags } from "../plugin.ts";
import { Bell, Bells, RunFeed, SessionRunEnded } from "./contract.ts";
import { teller } from "./tell.ts";

const SETTLE_MS = 1000;

export const Pressed = personTags.document("bells", {
  version: 1,
  schema: map(map(bool())),
  initial: () => ({}),
  persist: true,
  checkpointWhen: () => true,
});

const TellJob = personTags.job("tell-done", { version: 1, args: SessionRunEnded, result: obj({}) });

export function serveBells(host: FacetHost<PiRoamPrincipal>) {
  host.serve(Bells, (_params, self) => {
    const pressed = self.document(Pressed);
    const tell = teller(host, self);
    const mayRead = async (person: PersonId, session: SessionId, ctx: Ctx) => {
      const { answer } = await ctx.get(SessionAccess, { session, callerKey: callerKeyOf({ kind: "person", person }) });
      return (await until(answer, () => true, ctx))?.ticks.includes("read") === true;
    };
    const clear = async (session: SessionId, ctx: Ctx) => {
      if (pressed.value[session]) await pressed.change((draft) => void delete draft[session], ctx);
    };
    const told = self.job(TellJob, {
      run: async ({ session, conversation, how, text, asked }, ctx) => {
        await sleep(SETTLE_MS, ctx);
        const { info, activity } = await ctx.get(Workspace, { workspace: session });
        const summary = activity && ((await until(activity, () => true, ctx)).summary as SessionSummary | null);
        if (!summary || summary.main !== conversation || summary.busy > 0) return {};
        const chosen = pressed.value[session] ?? {};
        await clear(session, ctx);
        if (how === "stopped") return {};
        const people = new Set(Object.keys(chosen).filter((person) => chosen[person]) as PersonId[]);
        if (asked && chosen[asked] === undefined) people.add(asked);
        const { name } = await until(info, () => true, ctx);
        const note = {
          kind: "done" as const,
          workspace: session,
          title: `${how === "done" ? "Done" : "Failed"}: ${name}`,
          body: text,
          path: `/at/w/${session}?app=pi.coding.app`,
          tag: `done:${session}`,
        };
        await Promise.all(
          [...people].map(async (person) => (await mayRead(person, session, ctx)) && (await tell(person, { ...note, bell: chosen[person] === true }, ctx))),
        );
        return {};
      },
    });
    return {
      all: self.derive([pressed], ([all]) => all),
      press: async ({ session, person, on }, ctx) => {
        await pressed.change((draft) => {
          draft[session] = { ...draft[session], [person]: on };
        }, ctx);
        return null;
      },
      clear: async ({ session }, ctx) => {
        await clear(session, ctx);
        return null;
      },
      ended: async (run, ctx) => {
        await told.start(run, ctx);
        return null;
      },
      forget: async ({ persons }, ctx) => {
        await pressed.change((draft) => {
          for (const people of Object.values(draft)) for (const person of persons) delete people[person];
        }, ctx);
        return null;
      },
    };
  });

  host.serve(
    Bell,
    ({ session }, _principal, { person }, self) => {
      const bells = self.get(Bells, {});
      return {
        pressed: self.derive([bells.all], ([all]) => all[session]?.[person] ?? null),
        press: ({ on }, ctx) => bells.press({ session, person, on }, ctx),
      };
    },
    {
      admit: ({ session }, principal, self) => {
        if (principal.kind !== "person") return constant(deny("person-tags: only people can use the bell"));
        const { answer } = self.get(SessionAccess, { session, callerKey: callerKeyOf(principal) });
        return self.derive(
          [answer],
          ([given]): Admission<{ person: PersonId }> =>
            given?.ticks.includes("read") ? allow({ person: principal.person }) : deny("person-tags: you have no access to this session"),
        );
      },
    },
  );

  host.serve(
    RunFeed,
    (_params, _principal, { session }, self) => {
      const bells = self.get(Bells, {});
      return { ended: (run, ctx) => bells.ended({ session, ...run }, ctx) };
    },
    {
      admit: (_params, principal) =>
        constant(principal.kind === "worker" ? allow({ session: principal.session }) : deny("person-tags: only a session's worker can report runs")),
    },
  );

  contribute(host, personTags.id("forget-bells"), (self) => {
    const bells = self.get(Bells, {});
    self.contribute(SessionRemoved, async (session, ctx) => void (await bells.clear({ session }, ctx)));
    self.contribute(PersonsRemoved, async (persons, ctx) => void (await bells.forget({ persons: [...persons] }, ctx)));
  });
}
