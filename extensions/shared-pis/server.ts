import {
  allow,
  arr,
  type Context,
  type Ctx,
  constant,
  defineFacet,
  deny,
  forbidden,
  map,
  method,
  nul,
  obj,
  type PersonId,
  type PiRoamPrincipal,
  reportError,
  type SessionId,
  type Static,
  sleep,
  str,
  union,
  type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { type ConversationKey, switchesValue } from "@earendil-works/pi-roam/v1/harness";
import { admitOwner, callerKey, OwnerAccess, ServerCommands, Things } from "@earendil-works/pi-roam/v1/server";
import { serveToolSwitches } from "@earendil-works/pi-roam/v1/server/harness";
import {
  AgentSharedPis,
  Id,
  ReadAnswer,
  ReadArgs,
  RenameArgs,
  SearchAnswer,
  SearchArgs,
  SHARED_PIS_SWITCHES,
  SharedPi,
  SharedPis,
  SharedPisTools,
  Tunnel,
} from "./contract.ts";
import { sharedPis as plugin } from "./plugin.ts";
import { type Connection, connect, type Door, dial, enter, type ListedPi, listShared, signIn, signOut } from "./radius.ts";
import { followSessions, ownerOf, type Place, personOn, readSession, searchMessages, sessionsOf } from "./remote.ts";
import { placesOf } from "./shared-session.ts";
import { tunnel } from "./tunnel.ts";

const Switches = plugin.thingValue(SharedPisTools, "switches", switchesValue(SHARED_PIS_SWITCHES));
const LOOK_AGAIN = 60_000;
/** The pause before a lost Pi is tried again: it doubles from the first to the last. */
const FIRST_WAIT = 5_000;
const LAST_WAIT = 300_000;
/** How long an agent waits for the Pis to connect. */
const CONNECT_WAIT = 25_000;

/** What this Pi's owner calls the people behind the shared Pis: there they often go by a computer's account name. */
const Names = plugin.document("names", {
  schema: map(str()),
  version: 1,
  initial: () => ({}),
  persist: true,
  // One small value: a checkpoint each time keeps it a single row.
  checkpointWhen: () => true,
});

/** The connections to the shared Pis. A local object without params lives as long as the server, and so do they. */
const Connections = plugin.local("connections", {
  version: 1,
  params: {},
  members: {
    pis: arr(SharedPi),
    places: map(Id),
    /** A way in for one more connection: only the plugin's own server code asks. */
    way: method(obj({ pi: Id }), union([obj({ origin: str(), cookie: str(), token: str(), root: str(), person: str() }), nul()])),
    list: method(undefined, arr(SharedPi)),
    search: method(obj(SearchArgs), SearchAnswer),
    read: method(obj(ReadArgs), ReadAnswer),
    rename: method(obj(RenameArgs), arr(SharedPi)),
  },
});

export default defineFacet((host) => {
  serveToolSwitches(host, SharedPisTools, SHARED_PIS_SWITCHES, Switches);

  host.serve(Connections, (_params, self) => {
    const commands = self.registry(ServerCommands);
    const names = self.document(Names);
    const things = self.get(Things, {});
    const placesBy = self.writable<Readonly<Record<string, readonly string[]>>>({});
    const roots = new Map<string, string>();
    const persons = new Map<string, string>();
    const found = self.writable<SharedPi[]>([]);
    const named = (rows: readonly SharedPi[], given: Readonly<Record<string, string>>) => rows.map((row) => ({ ...row, owner: given[row.pi] ?? row.owner }));
    const pis = self.derive([found, names], ([rows, given]) => named(rows, given));
    /** Each open connection, with the main conversations read through it. */
    const live = new Map<string, { connection: Connection; mains: Map<SessionId, ConversationKey> }>();
    const known = new Map<string, { stop: AbortController }>();
    const shared = new Map<string, ListedPi>();
    /** The sign-ins not ended yet, by Pi: one that could not be ended is used again. */
    const tokens = new Map<string, string>();
    let looked = false;
    const set = (pi: string, change: Partial<SharedPi>) => found.set(found.value.map((row) => (row.pi === pi ? { ...row, ...change } : row)));

    /** Keeps one Pi connected until `signal` aborts. */
    async function keep(pi: ListedPi, signal: AbortSignal, ctx: Context) {
      const stopped = new Promise<void>((done) => signal.addEventListener("abort", () => done(), { once: true }));
      const over = () => signal.aborted || ctx.abortSignal?.aborted === true;
      let door: Door | undefined;
      const end = async () => {
        const token = tokens.get(pi.server);
        if (door && token && (await signOut(door, token)) && tokens.get(pi.server) === token) tokens.delete(pi.server);
      };
      for (let wait = FIRST_WAIT; !over(); wait = Math.min(wait * 2, LAST_WAIT)) {
        let connection: Connection | undefined;
        try {
          door = await enter(commands.value, pi, ctx);
          const token = tokens.get(pi.server) ?? (await signIn(door));
          tokens.set(pi.server, token);
          connection = await connect(door, token, ctx);
          if (over()) break;
          live.set(pi.server, { connection, mains: new Map() });
          const { host } = connection;
          persons.set(pi.server, await personOn(host, ctx));
          let asked = false;
          const show = async (rows: readonly Place[]) => {
            const [root] = rows[0]?.path ?? [];
            if (root) roots.set(pi.server, root.workspace);
            const places = rows.flatMap(({ path }) => path.slice(1).map(({ workspace }) => workspace));
            // A Pi that says it has a place of this one, archived or not, would get what the owner writes there.
            const here = await things.archivedOf({ workspaces: [...new Set(places)] as WorkspaceId[] }, ctx);
            const own = new Set<string>(here.map(({ workspace }) => workspace));
            if (over()) return;
            wait = FIRST_WAIT;
            const theirs = places.filter((place) => !own.has(place));
            placesBy.set({ ...placesBy.value, [pi.server]: theirs });
            const sessions = sessionsOf(rows).filter(({ session }) => theirs.includes(session));
            set(pi.server, { status: "online", sessions });
            const [first] = sessions;
            if (asked || !first) return;
            asked = true;
            void ownerOf(host, first.session, ctx).then(
              (owner) => owner && !over() && set(pi.server, { owner }),
              () => {},
            );
          };
          // One after the other: an older list must not come last.
          let shown = Promise.resolve();
          await followSessions(
            host,
            Promise.race([connection.closed, stopped]),
            (rows) => {
              shown = shown.then(() => show(rows)).catch((error) => reportError("shared-pis: can't read the list of sessions", error, ctx));
            },
            ctx,
          );
        } catch (error) {
          if (!over()) console.warn(`shared-pis: can't connect to ${pi.name ?? pi.server}: ${reason(error)}`);
          // The sign-in may be what failed.
          if (!over()) await end();
        } finally {
          // A newer connection may be in its place by now.
          if (live.get(pi.server)?.connection === connection) live.delete(pi.server);
          connection?.close();
        }
        if (over()) break;
        set(pi.server, { status: "failed" });
        // The pause ends with this object too, and the sign-in still has to end then.
        await Promise.race([sleep(wait, ctx).catch(() => {}), stopped]);
      }
      if (!known.has(pi.server)) await end();
    }

    async function look(ctx: Context) {
      const listed = await listShared(commands.value, ctx);
      shared.clear();
      // What is not shared any more is not asked for any more. A Pi that is only away keeps its places.
      placesBy.set(Object.fromEntries(Object.entries(placesBy.value).filter(([server]) => listed.some((pi) => pi.server === server))));
      for (const pi of listed) shared.set(pi.server, pi);
      for (const [server, { stop }] of known)
        if (!listed.some((pi) => pi.server === server && pi.status !== "offline")) {
          stop.abort();
          known.delete(server);
        }
      found.set(
        listed.map((pi) => {
          const row = found.value.find((row) => row.pi === pi.server);
          const status = pi.status === "offline" ? "offline" : row && row.status !== "offline" ? row.status : "connecting";
          return { pi: pi.server, owner: row?.owner ?? pi.name ?? pi.server, sessions: row?.sessions ?? [], status };
        }),
      );
      for (const pi of listed) {
        if (pi.status === "offline" || known.has(pi.server)) continue;
        const stop = new AbortController();
        known.set(pi.server, { stop });
        void keep(pi, stop.signal, ctx).catch((error) => reportError("shared-pis: lost a connection", error, ctx));
      }
    }

    self.onLive(async (ctx) => {
      try {
        for (;;) {
          await look(ctx).catch((error) => {
            if (!ctx.abortSignal?.aborted) console.warn(`shared-pis: can't get the shared Pis from Radius: ${reason(error)}`);
          });
          looked = true;
          await sleep(LOOK_AGAIN, ctx);
        }
      } finally {
        for (const { stop } of known.values()) stop.abort();
        known.clear();
      }
    });

    /** Waits until no Pi is still connecting. */
    const settled = async (ctx: Context) => {
      const from = Date.now();
      while ((!looked || found.value.some((pi) => pi.status === "connecting")) && Date.now() - from < CONNECT_WAIT) await sleep(100, ctx);
    };

    return {
      pis,
      places: self.derive([placesBy], ([said]) => placesOf(said)),
      async way({ pi }, ctx) {
        const listed = shared.get(pi);
        const token = tokens.get(pi);
        const root = roots.get(pi);
        const person = persons.get(pi);
        return listed && token && root && person && live.has(pi) ? { ...(await enter(commands.value, listed, ctx)), token, root, person } : null;
      },
      async list(ctx) {
        await settled(ctx);
        return named(found.value, names.value);
      },
      async search({ query, pi, limit = 20 }, ctx) {
        await settled(ctx);
        if (pi !== undefined && !found.value.some((row) => row.pi === pi)) throw unknownPi(pi);
        const { hits, failed }: Static<typeof SearchAnswer> = { hits: [], failed: [] };
        await Promise.all(
          named(found.value, names.value)
            .filter((row) => pi === undefined || row.pi === pi)
            .map(async ({ pi, owner, status }) => {
              const open = live.get(pi);
              if (!open) return void failed.push({ owner, why: status });
              try {
                for (const hit of await searchMessages(open.connection.host, query, limit, ctx))
                  hits.push({
                    pi,
                    owner,
                    session: hit.session,
                    conversation: hit.conversation,
                    name: hit.place.title,
                    entry: hit.entry,
                    role: hit.role,
                    at: hit.messageAt,
                    snippet: hit.snippet,
                  });
              } catch (error) {
                failed.push({ owner, why: reason(error) });
              }
            }),
        );
        // Every Pi ranks its own matches, so only their time compares.
        return { hits: hits.sort((a, b) => b.at - a.at).slice(0, limit), failed };
      },
      async read({ pi, ...args }, ctx) {
        await settled(ctx);
        const open = live.get(pi);
        if (!open) throw forbidden(`Pi "${pi}" is not online. Call the list tool to see which Pis are.`);
        return readSession(open.connection.host, args, open.mains, ctx);
      },
      async rename({ pi, name }, ctx) {
        await settled(ctx);
        if (!found.value.some((row) => row.pi === pi)) throw unknownPi(pi);
        await names.change((draft) => {
          draft[pi] = name;
        }, ctx);
        return named(found.value, names.value);
      },
    };
  });

  host.serve(
    SharedPis,
    (_params, _principal, _admitted, self) => {
      const connections = self.get(Connections, {});
      return { pis: connections.pis, places: connections.places };
    },
    { admit: admitOwner },
  );

  host.serve(
    Tunnel,
    ({ pi }, principal, _admitted, self) => {
      const connections = self.get(Connections, {});
      const things = self.get(Things, {});
      return tunnel(self, async (ctx) => {
        const way = await connections.way({ pi }, ctx);
        if (!way) return null;
        // Their top place becomes this Pi's, so the page shows their projects under its own; the owner is the same person there.
        const names: [string, string][] = [[way.root, await things.pi({}, ctx)]];
        if (principal.kind === "person") names.push([way.person, principal.person]);
        return { socket: dial(way, way.token), names };
      });
    },
    { admit: admitOwner },
  );

  host.serve(
    AgentSharedPis,
    (_params, _principal, _admitted, self) => {
      const connections = self.get(Connections, {});
      // The shared Pis open with the owner's sign-in, so nobody else may have them read.
      const ownersOnly = async (person: PersonId, ctx: Ctx<PiRoamPrincipal>) => {
        const access = await ctx.get(OwnerAccess, { callerKey: callerKey({ kind: "person", person, name: "" }) });
        if (!access.owner.value) throw forbidden("Only this Pi's owner can use shared sessions.");
      };
      return {
        async list({ by }, ctx) {
          await ownersOnly(by, ctx);
          return connections.list(ctx);
        },
        async search({ by, ...args }, ctx) {
          await ownersOnly(by, ctx);
          return connections.search(args, ctx);
        },
        async read({ by, ...args }, ctx) {
          await ownersOnly(by, ctx);
          return connections.read(args, ctx);
        },
        async rename({ by, ...args }, ctx) {
          await ownersOnly(by, ctx);
          return connections.rename(args, ctx);
        },
      };
    },
    {
      admit: (_params: object, principal: PiRoamPrincipal) => constant(principal.kind === "worker" ? allow({}) : deny("Only agents can use this.")),
    },
  );
});

const unknownPi = (pi: string) => forbidden(`No shared Pi has the id "${pi}". Call the list tool to see the ids.`);
const reason = (error: unknown) => (error instanceof Error ? error.message : String(error));
