import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import {
  allow,
  type CallerKey,
  type Context,
  type Ctx,
  callerKeyOf,
  constant,
  deny,
  type EpochMs,
  type FacetHost,
  forbidden,
  type PersonId,
  type PiRoamPrincipal,
  type SessionId,
  Workspace,
} from "@earendil-works/pi-roam/v1";
import { OwnerAccess, ServerRuntime, SessionAccess, Things } from "@earendil-works/pi-roam/v1/server";
import type { EntryId } from "@earendil-works/pi-roam/v1/worker";
import { OwnSearch } from "./contract.ts";
import { openChats, readChat, searchChats, sessionsWith } from "./own-chats.ts";

export const agentsOnly = (_params: object, principal: PiRoamPrincipal) =>
  constant(principal.kind === "worker" ? allow({ session: principal.session }) : deny("Only a session's agents can use this."));

export function serveOwnSearch(host: FacetHost<PiRoamPrincipal>) {
  host.serve(
    OwnSearch,
    (_params, _principal, { session: own }, self) => {
      const runtime = self.registry(ServerRuntime);
      const withChats = <T>(use: (chats: DatabaseSync, server: Ctx<PiRoamPrincipal>) => Promise<T>, ctx: Context) =>
        runtime.value.host.root(async (server) => {
          const chats = openChats(join(runtime.value.dataDir, "server", "search.sqlite"));
          try {
            return await use(chats, server);
          } finally {
            chats.close();
          }
        }, ctx);
      return {
        search: ({ by, queries, limit = 5, session }, ctx) =>
          withChats(async (chats, server) => {
            const candidates = session ? [session] : (sessionsWith(chats, queries) as SessionId[]).filter((other) => other !== own);
            const sessions = [...(await readable(by, candidates, server)).keys()];
            const { matches, others } = searchChats(chats, { queries, sessions, limit });
            const named = await readable(by, [...new Set([...matches, ...others].map((found) => found.session as SessionId))], server);
            const placed = <F extends Found>(found: readonly F[]) =>
              found.flatMap((one) => {
                const place = named.get(one.session as SessionId);
                return place ? [{ ...one, session: one.session as SessionId, entry: one.entry as EntryId, at: one.at as EpochMs, ...place }] : [];
              });
            return { matches: placed(matches), others: placed(others) };
          }, ctx),
        read: ({ by, session, entry }, ctx) =>
          withChats(async (chats, server) => {
            const entries = (await readable(by, [session], server)).has(session) ? readChat(chats, { session, entry }) : [];
            if (!entries.length) throw forbidden("No such message, or no access. Use `session` and `entry` from a search result.");
            return { entries: entries.map((one) => ({ ...one, entry: one.entry as EntryId, at: one.at as EpochMs })) };
          }, ctx),
      };
    },
    { admit: agentsOnly },
  );
}

type Found = { readonly session: string; readonly entry: number; readonly at: number };
type Place = { readonly name: string } | { readonly archived: true };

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
