import { allow, constant, defineFacet, deny, isChordError, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { People, raiseAsServer, serveRequestTypes, Things } from "@earendil-works/pi-roam/v1/server";
import { TagFeed, Tagged } from "./contract.ts";

// Puts each tag in the Inbox of the person it names.
export default defineFacet((host, self) => {
  serveRequestTypes(self, [Tagged]);
  host.serve(
    TagFeed,
    (_params, _principal, { session }, self) => {
      const things = self.get(Things, {});
      const people = self.get(People, {});
      return {
        async tagged({ by, to, ...input }, ctx) {
          const author = (await people.named({ person: by }, ctx))?.name ?? "Someone";
          for (const person of to) {
            const args = {
              workspace: session,
              input,
              // Pager shows it under the message.
              why: `${author} tagged you.`,
              by: { kind: "person", person: by } as const,
              key: `${input.conversation}:${input.entry}:${person}`,
              to: [person],
            };
            try {
              await raiseAsServer(things, Tagged, args, ctx);
            } catch (error) {
              // Someone who may not see the session gets no item, and keeps nobody else from theirs.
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
        constant(principal.kind === "worker" ? allow({ session: principal.session }) : deny("person-tags: a session's worker only")),
    },
  );
});
