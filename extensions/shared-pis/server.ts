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
  obj,
  type PersonId,
  type PiRoamPrincipal,
  reportError,
  type SessionId,
  type Static,
  sleep,
  str,
} from "@earendil-works/pi-roam/v1";
import { type ConversationKey, switchesValue } from "@earendil-works/pi-roam/v1/harness";
import { admitOwner, callerKey, OwnerAccess, ServerCommands } from "@earendil-works/pi-roam/v1/server";
import { serveToolSwitches } from "@earendil-works/pi-roam/v1/server/harness";
import {
  AgentSharedPis,
  ReadAnswer,
  ReadArgs,
  type RemoteSession,
  RenameArgs,
  SearchAnswer,
  SearchArgs,
  SHARED_PIS_SWITCHES,
  SharedPi,
  SharedPis,
  SharedPisTools,
} from "./contract.ts";
import { sharedPis as plugin } from "./plugin.ts";
import { type Connection, connect, type Door, enter, type ListedPi, listShared, signIn, signOut } from "./radius.ts";
import { followSessions, ownerOf, readSession, searchMessages } from "./remote.ts";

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
    const found = self.writable<SharedPi[]>([]);
    const named = (rows: readonly SharedPi[], given: Readonly<Record<string, string>>) => rows.map((row) => ({ ...row, owner: given[row.pi] ?? row.owner }));
    const pis = self.derive([found, names], ([rows, given]) => named(rows, given));
    /** Each open connection, with the main conversations read through it. */
    const live = new Map<string, { connection: Connection; mains: Map<SessionId, ConversationKey> }>();
    const known = new Map<string, { stop: AbortController }>();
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
          let asked = false;
          const show = (sessions: RemoteSession[]) => {
            if (over()) return;
            wait = FIRST_WAIT;
            set(pi.server, { status: "online", sessions });
            const [first] = sessions;
            if (asked || !first) return;
            asked = true;
            void ownerOf(host, first.session, ctx).then(
              (owner) => owner && !over() && set(pi.server, { owner }),
              () => {},
            );
          };
          await followSessions(host, Promise.race([connection.closed, stopped]), show, ctx);
        } catch (error) {
          if (!over()) console.warn(`shared-pis: ${pi.name ?? pi.server} is not connected: ${reason(error)}`);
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
      for (const [server, { stop }] of known)
        if (!listed.some((pi) => pi.server === server && pi.status !== "offline")) {
          stop.abort();
          known.delete(server);
        }
      found.set(
        listed.map((pi) => {
          const row = found.value.find((row) => row.pi === pi.server);
          const status = pi.status === "offline" ? "offline" : row && row.status !== "offline" ? row.status : "connecting";
          return { pi: pi.server, organization: pi.organization?.id ?? "", owner: row?.owner ?? pi.name ?? pi.server, sessions: row?.sessions ?? [], status };
        }),
      );
      for (const pi of listed) {
        if (pi.status === "offline" || known.has(pi.server)) continue;
        const stop = new AbortController();
        known.set(pi.server, { stop });
        void keep(pi, stop.signal, ctx).catch((error) => reportError("shared-pis: a shared Pi", error, ctx));
      }
    }

    self.onLive(async (ctx) => {
      try {
        for (;;) {
          await look(ctx).catch((error) => {
            if (!ctx.abortSignal?.aborted) console.warn(`shared-pis: the shared Pis were not listed: ${reason(error)}`);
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
      async list(ctx) {
        await settled(ctx);
        return named(found.value, names.value);
      },
      async search({ query, pi, limit = 20 }, ctx) {
        await settled(ctx);
        if (pi !== undefined && !found.value.some((row) => row.pi === pi)) throw forbidden(`shared-pis: no shared Pi ${pi}; list them first`);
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
        if (!open) throw forbidden(`shared-pis: no shared Pi ${pi} is connected; list them first`);
        return readSession(open.connection.host, args, open.mains, ctx);
      },
      async rename({ pi, name }, ctx) {
        await settled(ctx);
        if (!found.value.some((row) => row.pi === pi)) throw forbidden(`shared-pis: no shared Pi ${pi}; list them first`);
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
      return { pis: connections.pis, read: (args, ctx) => connections.read(args, ctx) };
    },
    { admit: admitOwner },
  );

  host.serve(
    AgentSharedPis,
    (_params, _principal, _admitted, self) => {
      const connections = self.get(Connections, {});
      const ownersOnly = async (person: PersonId, ctx: Ctx<PiRoamPrincipal>) => {
        const access = await ctx.get(OwnerAccess, { callerKey: callerKey({ kind: "person", person, name: "" }) });
        if (!access.owner.value) throw forbidden("shared-pis: only this Pi's owner may have an agent read the Pis shared with them");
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
      admit: (_params: object, principal: PiRoamPrincipal) => constant(principal.kind === "worker" ? allow({}) : deny("shared-pis: a session's worker only")),
    },
  );
});

const reason = (error: unknown) => (error instanceof Error ? error.message : String(error));
