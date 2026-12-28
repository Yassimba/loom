import { execFile } from "node:child_process";
import { allow, constant, deny, type FacetHost, type FacetSelf, isChordError, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { People, raiseAsServer, serveRequestTypes, Things } from "@earendil-works/pi-roam/v1/server";
import { TagFeed, Tagged } from "./contract.ts";

/** Puts each tag in the Inbox of the person it names. */
export function serveTags(host: FacetHost<PiRoamPrincipal>, self: FacetSelf) {
  serveRequestTypes(self, [Tagged]);
  host.serve(
    TagFeed,
    (_params, _principal, { session }, self) => {
      const things = self.get(Things, {});
      const people = self.get(People, {});
      return {
        async tagged({ by, to, ...input }, ctx) {
          for (const person of to) {
            const args = {
              workspace: session,
              input,
              why: "Tagged you in a message.",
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
            if (process.platform === "darwin" && person === (await people.owner({}, ctx)).person) {
              popup(`${(await people.named({ person: by }, ctx))?.name} tagged you`, input.text);
            }
          }
          return null;
        },
      };
    },
    {
      admit: (_params: object, principal: PiRoamPrincipal) =>
        constant(principal.kind === "worker" ? allow({ session: principal.session }) : deny("loom: a session's worker only")),
    },
  );
}

/** Shows a macOS notification. People choose the words: after `--` they are never options or script, and no argument may hold a null character. */
function popup(title: string, text: string) {
  const script = ["on run {heading, body}", "display notification body with title heading", "end run"].flatMap((line) => ["-e", line]);
  const words = [title, text].map((word) => word.replaceAll("\0", ""));
  execFile("osascript", [...script, "--", ...words], (error) => {
    if (error) console.warn(`loom: the notification was not shown: ${error.message}`);
  });
}
