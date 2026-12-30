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
  SessionId,
  type Static,
  sleep,
  str,
  union,
  type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { switchesValue } from "@earendil-works/pi-roam/v1/harness";
import { admitOwner, callerKey, OwnerAccess, ServerCommands, ServerRuntime, serveSelections, Things } from "@earendil-works/pi-roam/v1/server";
import { MachineConnections } from "@earendil-works/pi-roam/v1/server/environments";
import { serveToolSwitches } from "@earendil-works/pi-roam/v1/server/harness";
import {
  AgentSharedPis,
  Id,
  ListArgs,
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
  Tunnel,
} from "./contract.ts";
import { followOwnRepos, OwnProjects, repoOfSession } from "./own-repos.ts";
import { sharedPis as plugin } from "./plugin.ts";
import { dial, enter, type ListedPi, listShared } from "./radius.ts";
import { notOnline, type PiState, RemotePi } from "./remote-pi.ts";
import { undisputed } from "./shared-session.ts";
import { bringTags } from "./tags.ts";
import { tunnel } from "./tunnel.ts";

const Switches = plugin.thingValue(SharedPisTools, "switches", switchesValue(SHARED_PIS_SWITCHES));
const LOOK_AGAIN = 60_000;
/** How long an agent waits for the Pis to connect. */
const CONNECT_WAIT = 25_000;
/** The most a Pi answers to one search: what is not on the asked repository is left out only after it. */
const SEARCH_MAX = 100;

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
    repos: map(str()),
    /** A way in for one more connection: only the plugin's own server code asks. */
    way: method(obj({ pi: Id }), union([obj({ origin: str(), cookie: str(), token: str(), root: str(), person: str() }), nul()])),
    /** `from`: the session that asks, whose repository `project` means. */
    list: method(obj({ from: SessionId, ...ListArgs }), arr(SharedPi)),
    search: method(obj({ from: SessionId, ...SearchArgs }), SearchAnswer),
    read: method(obj(ReadArgs), ReadAnswer),
    rename: method(obj(RenameArgs), arr(SharedPi)),
  },
});

export default defineFacet((host) => {
  serveToolSwitches(host, SharedPisTools, SHARED_PIS_SWITCHES, Switches);
  serveSelections(host, [OwnProjects]);

  host.serve(Connections, (_params, self) => {
    const commands = self.registry(ServerCommands);
    const names = self.document(Names);
    const things = self.get(Things, {});
    const runtime = self.registry(ServerRuntime);
    const machines = self.registry(MachineConnections);
    const own = () => ({ host: runtime.value.host, machines: machines.value });
    const repos = self.writable<Readonly<Record<string, string>>>({});
    /** Every Pi that was shared since the server started, and those shared now, in Radius's order. */
    const remotes = new Map<string, RemotePi>();
    let shared: RemotePi[] = [];
    const states = self.writable<readonly PiState[]>([]);
    const believed = self.derive([states], ([now]) => undisputed(now));
    const places = self.derive([believed], ([{ places }]) => places);
    const named = (rows: readonly SharedPi[], given: Readonly<Record<string, string>>) => rows.map((row) => ({ ...row, owner: given[row.pi] ?? row.owner }));
    const pis = self.derive([believed, names], ([now, given]) => named(now.pis, given));
    let looked = false;

    const changed = () => states.set(shared.map(({ state }) => state));
    const remoteOf = (listed: ListedPi) =>
      new RemotePi(listed, {
        enter: (pi, ctx) => enter(commands.value, pi, ctx),
        // A Pi that says it has a place of this one would get what the owner writes there.
        here: async (places, ctx) => new Set((await things.archivedOf({ workspaces: places as WorkspaceId[] }, ctx)).map(({ workspace }) => workspace)),
        connected: (host, ctx) => bringTags(runtime.value.host, host, listed.server, places, ctx),
        changed,
      });

    async function look(ctx: Context) {
      const listing = await listShared(commands.value, ctx);
      for (const [server, remote] of remotes) if (!listing.some((pi) => pi.server === server)) remote.unlisted();
      shared = listing.map((listed) => {
        const remote = remotes.get(listed.server) ?? remoteOf(listed);
        remotes.set(listed.server, remote);
        remote.listed(listed, ctx);
        return remote;
      });
      changed();
    }

    self.onLive(async (ctx) => {
      for (;;) {
        await look(ctx).catch((error) => {
          if (!ctx.abortSignal?.aborted) console.warn(`shared-pis: can't get the shared Pis from Radius: ${reason(error)}`);
        });
        looked = true;
        await sleep(LOOK_AGAIN, ctx);
      }
    });

    self.onLive(async (ctx) => {
      for (;;) {
        await followOwnRepos(own, (now) => JSON.stringify(now) !== JSON.stringify(repos.value) && repos.set(now), ctx).catch((error) => {
          if (!ctx.abortSignal?.aborted) reportError("shared-pis: can't read the repositories of the projects here", error, ctx);
        });
        await sleep(LOOK_AGAIN, ctx);
      }
    });

    const rows = () => named(undisputed(states.value).pis, names.value);
    const sharedPi = (pi: string) => shared.find(({ state }) => state.pi === pi);

    /** Waits until no Pi is still connecting. */
    const settled = async (ctx: Context) => {
      const from = Date.now();
      while ((!looked || shared.some(({ state }) => state.status === "connecting")) && Date.now() - from < CONNECT_WAIT) await sleep(100, ctx);
    };

    /** Whether a session is on the repository `from` works in; everyone's are when `project` is not asked. */
    const onProject = async (from: SessionId, project: "this" | undefined, ctx: Context) => {
      if (project === undefined) return () => true;
      const repo = await repoOfSession(own(), from, ctx).catch(() => {
        throw forbidden("Can't read the git remote of this session's folder now. Try again later, or leave out `project` to get all.");
      });
      if (!repo)
        throw forbidden("This session's folder has no git remote named origin, so no shared session can be matched to it. Leave out `project` to get all.");
      await Promise.race([Promise.all(shared.map(({ reposAsked }) => reposAsked)), sleep(CONNECT_WAIT, ctx)]);
      return (row: RemoteSession | undefined) => row?.repo === repo;
    };

    return {
      pis,
      repos: self.derive([repos], ([found]) => ({ ...found })),
      places,
      way: async ({ pi }, ctx) => (await sharedPi(pi)?.way(ctx)) ?? null,
      async list({ from, project }, ctx) {
        await settled(ctx);
        const wanted = await onProject(from, project, ctx);
        return rows().map((row) => ({ ...row, sessions: row.sessions.filter(wanted) }));
      },
      async search({ from, query, pi, limit = 20, project }, ctx) {
        await settled(ctx);
        const wanted = await onProject(from, project, ctx);
        if (pi !== undefined && !sharedPi(pi)) throw unknownPi(pi);
        const { hits, failed }: Static<typeof SearchAnswer> = { hits: [], failed: [] };
        await Promise.all(
          rows()
            .filter((row) => pi === undefined || row.pi === pi)
            .map(async ({ pi, owner, sessions }) => {
              try {
                const matches = (await sharedPi(pi)?.search(query, project ? SEARCH_MAX : limit, ctx)) ?? [];
                if (project && matches.length === SEARCH_MAX)
                  failed.push({ owner, why: `Only the first ${SEARCH_MAX} matches in all projects were checked. Search for more specific words.` });
                for (const hit of matches) {
                  if (!wanted(sessions.find(({ session }) => session === hit.session))) continue;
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
                }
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
        const remote = sharedPi(pi);
        if (!remote) throw notOnline(pi);
        return remote.read(args, ctx);
      },
      async rename({ pi, name }, ctx) {
        await settled(ctx);
        if (!sharedPi(pi)) throw unknownPi(pi);
        await names.change((draft) => {
          draft[pi] = name;
        }, ctx);
        return rows();
      },
    };
  });

  host.serve(
    SharedPis,
    (_params, _principal, _admitted, self) => {
      const connections = self.get(Connections, {});
      return { pis: connections.pis, places: connections.places, repos: connections.repos };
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
    (_params, _principal, { session: from }, self) => {
      const connections = self.get(Connections, {});
      // The shared Pis open with the owner's sign-in, so nobody else may have them read.
      const ownersOnly = async (person: PersonId, ctx: Ctx<PiRoamPrincipal>) => {
        const access = await ctx.get(OwnerAccess, { callerKey: callerKey({ kind: "person", person, name: "" }) });
        if (!access.owner.value) throw forbidden("Only this Pi's owner can use shared sessions.");
      };
      return {
        async list({ by, ...args }, ctx) {
          await ownersOnly(by, ctx);
          return connections.list({ from, ...args }, ctx);
        },
        async search({ by, ...args }, ctx) {
          await ownersOnly(by, ctx);
          return connections.search({ from, ...args }, ctx);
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
      admit: (_params: object, principal: PiRoamPrincipal) =>
        constant(principal.kind === "worker" ? allow({ session: principal.session }) : deny("Only agents can use this.")),
    },
  );
});

const unknownPi = (pi: string) => forbidden(`No shared Pi has the id "${pi}". Call the list tool to see the ids.`);
const reason = (error: unknown) => (error instanceof Error ? error.message : String(error));
