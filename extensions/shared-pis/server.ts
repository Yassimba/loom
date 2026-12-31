import {
  arr,
  type Context,
  type Ctx,
  defineFacet,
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
  until,
  type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { switchesValue } from "@earendil-works/pi-roam/v1/harness";
import { admitOwner, callerKey, OwnerAccess, ServerCommands, ServerRuntime, serveSelections, Things } from "@earendil-works/pi-roam/v1/server";
import { MachineConnections } from "@earendil-works/pi-roam/v1/server/environments";
import { serveToolSwitches } from "@earendil-works/pi-roam/v1/server/harness";
import { RadiusAccess } from "@earendil-works/pi-roam/v1/server/radius";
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
import { Looks, within } from "./looks.ts";
import { followOwnRepos, OwnProjects, repoOfSession } from "./own-repos.ts";
import { agentsOnly, serveOwnSearch } from "./own-search.ts";
import { sharedPis as plugin } from "./plugin.ts";
import { dial, enter, type ListedPi, listShared } from "./radius.ts";
import { notOnline, type PiState, RemotePi } from "./remote-pi.ts";
import { undisputed } from "./shared-session.ts";
import { bringTags } from "./tags.ts";
import { tunnel } from "./tunnel.ts";

const Switches = plugin.thingValue(SharedPisTools, "switches", switchesValue(SHARED_PIS_SWITCHES));
const REPOS_AGAIN = 60_000;
const CONNECT_WAIT = 25_000;
const LOOK_WAIT = 3_000;
const SEARCH_MAX = 100;

const Names = plugin.document("names", {
  schema: map(str()),
  version: 1,
  initial: () => ({}),
  persist: true,
  checkpointWhen: () => true,
});

const Connections = plugin.local("connections", {
  version: 1,
  params: {},
  members: {
    pis: arr(SharedPi),
    places: map(Id),
    repos: map(str()),
    way: method(obj({ pi: Id }), union([obj({ origin: str(), cookie: str(), token: str(), root: str(), person: str() }), nul()])),
    look: method(),
    list: method(obj({ from: SessionId, ...ListArgs }), arr(SharedPi)),
    search: method(obj({ from: SessionId, ...SearchArgs }), SearchAnswer),
    read: method(obj(ReadArgs), ReadAnswer),
    rename: method(obj(RenameArgs), arr(SharedPi)),
  },
});

export default defineFacet((host) => {
  serveToolSwitches(host, SharedPisTools, SHARED_PIS_SWITCHES, Switches);
  serveSelections(host, [OwnProjects]);
  serveOwnSearch(host);

  host.serve(Connections, (_params, self) => {
    const commands = self.registry(ServerCommands);
    const names = self.document(Names);
    const things = self.get(Things, {});
    const runtime = self.registry(ServerRuntime);
    const machines = self.registry(MachineConnections);
    const own = () => ({ host: runtime.value.host, machines: machines.value });
    const repos = self.writable<Readonly<Record<string, string>>>({});
    const remotes = new Map<string, RemotePi>();
    let shared: RemotePi[] = [];
    const states = self.writable<readonly PiState[]>([]);
    const believed = self.derive([states], ([now]) => undisputed(now));
    const places = self.derive([believed], ([{ places }]) => places);
    const named = (rows: readonly SharedPi[], given: Readonly<Record<string, string>>) => rows.map((row) => ({ ...row, owner: given[row.pi] ?? row.owner }));
    const pis = self.derive([believed, names], ([now, given]) => named(now.pis, given));
    const looks = new Looks();

    const changed = () => states.set(shared.map(({ state }) => state));
    const remoteOf = (listed: ListedPi) =>
      new RemotePi(listed, {
        enter: (pi, ctx) => enter(commands.value, pi, ctx),
        here: async (places, ctx) => new Set((await things.archivedOf({ workspaces: places as WorkspaceId[] }, ctx)).map(({ workspace }) => workspace)),
        connected: (host, ctx) => bringTags(runtime.value.host, host, listed.server, places, ctx),
        changed,
      });

    async function look(ctx: Context) {
      // Without the Radius plugin nobody can say what is shared: keep what is known.
      if (!commands.value.has("radius-pis")) return;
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

    self.onLive((ctx) => looks.run(look, ctx));
    // Radius signs in after this starts, and only then says which Pis are shared.
    self.on(self.registry(RadiusAccess), () => void looks.now());
    self.on(commands, () => void looks.now());

    self.onLive(async (ctx) => {
      for (;;) {
        await followOwnRepos(own, (now) => JSON.stringify(now) !== JSON.stringify(repos.value) && repos.set(now), ctx).catch((error) => {
          if (!ctx.abortSignal?.aborted) reportError("shared-pis: can't read your projects' repositories", error, ctx);
        });
        await sleep(REPOS_AGAIN, ctx);
      }
    });

    const rows = () => named(undisputed(states.value).pis, names.value);
    const sharedPi = (pi: string) => shared.find(({ state }) => state.pi === pi);

    /** Waits for the first look, and then for the Pis it found to connect or fail. */
    const settled = (ctx: Context) =>
      within(
        CONNECT_WAIT,
        async (ctx) => {
          await looks.first;
          await until(states, (now) => now.every(({ status }) => status !== "connecting"), ctx);
        },
        ctx,
      );
    /** Looks again first. If Radius is slow, what is known will do. */
    const refreshed = async (ctx: Context) => {
      await within(LOOK_WAIT, () => looks.now(), ctx);
      await settled(ctx);
    };

    const onProject = async (from: SessionId, project: "this" | undefined, ctx: Context) => {
      if (project === undefined) return () => true;
      const repo = await repoOfSession(own(), from, ctx).catch(() => {
        throw forbidden("Can't read this folder's git remote. Try again, or leave out `project`.");
      });
      if (!repo) throw forbidden("This folder has no git remote named `origin`. Leave out `project`.");
      await within(CONNECT_WAIT, () => Promise.all(shared.map(({ reposAsked }) => reposAsked)), ctx);
      return (row: RemoteSession | undefined) => row?.repo === repo;
    };

    return {
      pis,
      repos: self.derive([repos], ([found]) => ({ ...found })),
      places,
      way: async ({ pi }, ctx) => (await sharedPi(pi)?.way(ctx)) ?? null,
      async look() {
        for (const remote of shared) remote.retry();
        await looks.now();
        return null;
      },
      async list({ from, project }, ctx) {
        await refreshed(ctx);
        const wanted = await onProject(from, project, ctx);
        return rows().map((row) => ({ ...row, sessions: row.sessions.filter(wanted) }));
      },
      async search({ from, query, pi, limit = 20, project }, ctx) {
        await refreshed(ctx);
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
                  failed.push({ owner, why: `Only the first ${SEARCH_MAX} matches were checked. Use more specific words.` });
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
      return { pis: connections.pis, places: connections.places, repos: connections.repos, look: (ctx) => connections.look(ctx) };
    },
    { admit: admitOwner },
  );

  host.serve(
    Tunnel,
    ({ pi }, principal, _admitted, self) => {
      const connections = self.get(Connections, {});
      const things = self.get(Things, {});
      return tunnel(self, async (ctx) => {
        await until(connections.pis, (pis) => pis.some((row) => row.pi === pi && row.status === "online"), ctx);
        const way = await connections.way({ pi }, ctx);
        if (!way) return null;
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
    { admit: agentsOnly },
  );
});

const unknownPi = (pi: string) => forbidden(`No shared Pi has the id "${pi}". Use the list tool to see the ids.`);
const reason = (error: unknown) => (error instanceof Error ? error.message : String(error));
