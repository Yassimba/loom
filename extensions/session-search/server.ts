import {
  allow,
  type CallerKey,
  type Ctx,
  callerKeyOf,
  constant,
  defineFacet,
  deny,
  type EpochMs,
  type PersonId,
  type PiRoamPrincipal,
  reportError,
  type SessionId,
  Workspace,
} from "@earendil-works/pi-roam/v1";
import { OwnerAccess, ServerRuntime, SessionAccess, Things } from "@earendil-works/pi-roam/v1/server";
import { ByMeaning } from "./contract.server.ts";
import { AgentSearch } from "./contract.ts";
import { CANDIDATES, chatsIn, openChats, savedSessions, searchChats, sessionsWith } from "./src/search.ts";

export default defineFacet((host) => {
  host.serve(ByMeaning, { compose: ([first]) => first?.value });
  host.serve(
    AgentSearch,
    (_params, _principal, { session: own }, self) => {
      const runtime = self.registry(ServerRuntime);
      const byMeaning = self.registry(ByMeaning);
      return {
        // Only the server may ask what another person can read, and what another session is called.
        search: ({ by, queries, limit = 5 }, ctx) =>
          runtime.value.host.root(async (server) => {
            const chats = openChats(chatsIn(runtime.value.dataDir));
            try {
              // The agent has its own session in view, and the question it is answering would match best.
              const possible = byMeaning.value ? savedSessions(chats) : sessionsWith(chats, queries);
              const others = (possible as SessionId[]).filter((session) => session !== own);
              const sessions = [...(await readable(by, others, server)).keys()];
              const alike = await byMeaning.value?.({ queries, sessions, limit: CANDIDATES }).catch((error) => {
                reportError("session-search: searched by words only", error, server);
                return [];
              });
              const found = searchChats(chats, { queries, sessions, limit }, alike);
              // Read last: someone may have lost access in the meantime.
              const named = await readable(by, [...new Set(found.map(({ session }) => session as SessionId))], server);
              const matches = found.flatMap((match) => {
                const session = match.session as SessionId;
                const place = named.get(session);
                return place ? [{ ...match, session, at: match.at as EpochMs, ...place }] : [];
              });
              return { matches };
            } finally {
              chats.close();
            }
          }, ctx),
      };
    },
    {
      admit: (_params: object, principal: PiRoamPrincipal) =>
        constant(principal.kind === "worker" ? allow({ session: principal.session }) : deny("session-search: a session's worker only")),
    },
  );
});

type Place = { readonly name: string } | { readonly archived: true };

/**
 * Which of `sessions` the person may read. Nobody can open an archived session, but an owner may restore each of them,
 * so an owner finds what was said there too. Pi Roam gives the server no name for those.
 */
async function readable(person: PersonId, sessions: readonly SessionId[], server: Ctx<PiRoamPrincipal>): Promise<Map<SessionId, Place>> {
  const callerKey = callerKeyOf({ kind: "person", person });
  const owner = await server.get(OwnerAccess, { callerKey });
  const things = await server.get(Things, {});
  const archived = new Set<string>(
    (owner.owner.value ? await things.archivedOf({ workspaces: [...sessions] }, server) : []).flatMap((row) => (row.archived ? [row.workspace] : [])),
  );
  const places = await Promise.all(sessions.map((session) => (archived.has(session) ? ({ archived: true } as const) : placeOf(session, callerKey, server))));
  return new Map(sessions.flatMap((session, at) => (places[at] ? [[session, places[at]] as const] : [])));
}

/** A live session's name; `undefined` when the caller may not read it. */
async function placeOf(session: SessionId, callerKey: CallerKey, server: Ctx<PiRoamPrincipal>): Promise<Place | undefined> {
  const access = await server.get(SessionAccess, { session, callerKey });
  try {
    if (access.state.value.kind !== "live" || !access.answer.value?.ticks.includes("read")) return undefined;
    const workspace = await server.get(Workspace, { workspace: session });
    try {
      return { name: workspace.info.value.name };
    } finally {
      workspace.release();
    }
  } finally {
    access.release();
  }
}
