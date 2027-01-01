import {
  allow,
  type Context,
  constant,
  defineFacet,
  deny,
  isChordError,
  NO_THING,
  type PiRoamPrincipal,
  type SessionId,
  ShareList,
  until,
} from "@earendil-works/pi-roam/v1";
import { People, raiseAsServer, ServerRuntime, serveRequestTypes, Things } from "@earendil-works/pi-roam/v1/server";
import { TagFeed, Tagged, TaggedElsewhere, TagsElsewhere } from "./contract.ts";
import { serveNotifications } from "./notifications/server.ts";
import { personTags } from "./plugin.ts";
import { namedBy } from "./typed.ts";

export default defineFacet((host, self) => {
  serveNotifications(host);
  serveRequestTypes(self, [Tagged, TaggedElsewhere]);
  host.serve(TagsElsewhere, (_params, self) => {
    const things = self.get(Things, {});
    return {
      async raise({ input, key }, ctx) {
        const args = {
          workspace: await things.pi({}, ctx),
          input,
          why: `${input.from?.by || "Someone"} tagged you in ${input.from?.name || "a shared session"}.`,
          by: { kind: "plugin", plugin: personTags.name } as const,
          key,
          to: [await things.owner({}, ctx)],
        };
        return (await raiseAsServer(things, TaggedElsewhere, args, ctx)).request;
      },
    };
  });
  host.serve(
    TagFeed,
    (_params, _principal, { session }, self) => {
      const things = self.get(Things, {});
      const people = self.get(People, {});
      const runtime = self.registry(ServerRuntime);
      const peopleIn = async (workspace: SessionId, ctx: Context) => {
        const owner = await things.owner({}, ctx);
        return runtime.value.host.root(
          async (as) => {
            const { list } = await as.get(ShareList, { workspace, thing: NO_THING });
            const { rows } = await until(list, ({ rows }) => rows.length > 0, as);
            return rows.flatMap(({ party, name }) => (party.kind === "person" ? [{ person: party.person, name }] : []));
          },
          ctx,
          { principal: { kind: "person", person: owner, name: "" } },
        );
      };
      return {
        async tagged({ by, to, typed, ...input }, ctx) {
          const tagged = new Set(to);
          const here = typed.length ? await peopleIn(session, ctx) : [];
          for (const text of typed) {
            const person = namedBy(text, here)?.person;
            if (person && person !== by) tagged.add(person);
          }
          const author = (await people.named({ person: by }, ctx))?.name ?? "Someone";
          for (const person of tagged) {
            const args = {
              workspace: session,
              input,
              why: `${author} tagged you.`,
              by: { kind: "person", person: by } as const,
              key: `${input.conversation}:${input.entry}:${person}`,
              to: [person],
            };
            try {
              await raiseAsServer(things, Tagged, args, ctx);
            } catch (error) {
              if (isChordError(error) && error.code === "invalid") continue;
              throw error;
            }
          }
          return null;
        },
      };
    },
    {
      admit: (_params: object, principal: PiRoamPrincipal) =>
        constant(principal.kind === "worker" ? allow({ session: principal.session }) : deny("person-tags: only a session's worker can report tags")),
    },
  );
});
