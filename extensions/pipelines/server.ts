import { readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  type Context,
  type Ctx,
  constant,
  contribute,
  defineFacet,
  forbidden,
  idOf,
  invalid,
  type MessageData,
  PI_WORKSPACE,
  type PiRoamPrincipal,
  SelectionList,
  sessionOf,
  type ThingId,
  ThingsList,
  until,
  uuidv7,
  Workspace,
  type WorkspaceId,
  withTicks,
} from "@earendil-works/pi-roam/v1";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { admitOwner, OneThing, ServerRuntime, serveSelections, thingServer } from "@earendil-works/pi-roam/v1/server";
import { nearestDefaults } from "@earendil-works/pi-roam/v1/server/sessions";
import { ShellVariableFollowers } from "@earendil-works/pi-roam/v1/server/shell-env";
import { AgentConversation, AgentKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { PageKind, Pipelines, Projects, type Snapshot } from "./contract.ts";
import { messages } from "./messages.ts";
import { pipelines as plugin } from "./plugin.ts";
import { taskFor } from "./src/ask.ts";
import { clonesIn, rootsOf } from "./src/folders.ts";
import { github } from "./src/github.ts";
import { gitlab } from "./src/gitlab.ts";
import { createReader, type Reader } from "./src/reader.ts";
import { canRead, isGitHub, type ProxyVariables, SiteError, siteRequest } from "./src/request.ts";
import { SiteTokens, serveSiteTokens } from "./tokens.ts";

const SHELL_WAIT = 6_000;
const PROXY = ["HTTPS_PROXY", "https_proxy", "NO_PROXY", "no_proxy"];
type Root = Ctx<PiRoamPrincipal>;
type PiProject = { readonly workspace: WorkspaceId; readonly folder: string };

/** The page is made with the plugin. */
const thePage = async (root: Root) => (await until((await root.get(OneThing, { kind: PageKind.name })).thing, (id) => id !== "", root)) as ThingId;
const thisDevice = async (root: Root) => (await root.get(OneThing, { kind: ThisDevice.name })).thing.value as MachineId;

/** The projects of this Pi whose folder is on this computer. */
async function projectsHere(root: Root): Promise<PiProject[]> {
  const device = await thisDevice(root);
  const list = await root.get(SelectionList, { screen: Projects.name, selection: Projects.name, workspace: PI_WORKSPACE });
  const followed = await list.list.watch(root);
  try {
    while (followed.value.moreAfter) await list.more(root);
    const found = await Promise.all(
      followed.value.rows.map(async ({ row }) => {
        const workspace = row as WorkspaceId;
        const { location } = await nearestDefaults(workspace, root);
        return location?.kind === "folder" && location.location.machine === device ? [{ workspace, folder: location.location.folder }] : [];
      }),
    );
    return found.flat();
  } finally {
    await followed.stop();
    list.release();
  }
}

export default defineFacet((host) => {
  serveSelections(host, [Projects]);
  thingServer(host, PageKind, { implement: () => ({}) });
  serveSiteTokens(host);

  // The proxy of a terminal, which a server started from the Dock doesn't know of.
  const shell = new Map<string, string | undefined>();
  const shellRead = Promise.withResolvers<void>();
  contribute(host, plugin.id("shell"), (self) =>
    self.contribute(ShellVariableFollowers, [
      {
        follower: plugin.id("shell"),
        names: constant(PROXY),
        changed: async (name, value) => {
          shell.set(name, value);
          if (PROXY.every((it) => shell.has(it))) shellRead.resolve();
        },
        notFollowed: async () => {},
      },
    ]),
  );
  let shellWait: Promise<void> | undefined;
  const shellNow = () => (shellWait ??= Promise.race([shellRead.promise, new Promise<void>((done) => setTimeout(done, SHELL_WAIT))]));
  const proxy = async (): Promise<ProxyVariables> => {
    await shellNow();
    // Of one place, never mixed: `https_proxy` of the one would win from `HTTPS_PROXY` of the other.
    const named = PROXY.some((name) => shell.get(name));
    return Object.fromEntries(
      PROXY.flatMap((name) => {
        const value = named ? shell.get(name) : process.env[name];
        return value ? [[name, value]] : [];
      }),
    );
  };

  /** Read once from the vault; a site without one has an empty text. */
  const tokens = new Map<string, string>();
  const loadTokens = async (hosts: Iterable<string>, root: Root) => {
    const thing = await thePage(root);
    const kept = await root.get(SiteTokens, {});
    for (const site of new Set(hosts)) if (!tokens.has(site)) tokens.set(site, (await kept.token({ thing, host: site }, root)) ?? "");
  };

  let cacheDir = "";
  const file = () => join(cacheDir, "yassimba.pipelines.json");
  const reader = createReader({
    forgeOf: (name) => {
      const ask = siteRequest(name, () => tokens.get(name), proxy);
      return isGitHub(name) ? github(ask) : gitlab(name, ask);
    },
    cache: {
      load: () => readFile(file(), "utf8").catch(() => ""),
      save: async (text) => {
        // Whole or not at all, and only for you: it has the names of your projects.
        await writeFile(`${file()}.new`, text, { mode: 0o600 });
        await rename(`${file()}.new`, file());
      },
    },
  });

  host.serve(
    Pipelines,
    (_params, _principal, _admitted, self) => {
      const runtime = self.registry(ServerRuntime);
      const parts = {
        repos: self.writable<Snapshot["repos"]>([]),
        changes: self.writable<Snapshot["changes"]>([]),
        running: self.writable<Snapshot["running"]>([]),
        problems: self.writable<Snapshot["problems"]>([]),
        checkedAt: self.writable(0),
      };
      const sent = new Map<string, string>();
      const show = (snapshot: Snapshot) => {
        for (const part of ["repos", "changes", "running", "problems", "checkedAt"] as const) {
          // What did not change is not sent again.
          const text = JSON.stringify(snapshot[part]);
          if (sent.get(part) === text) continue;
          sent.set(part, text);
          parts[part].set(snapshot[part] as never);
        }
      };
      const refresh = async (manual: boolean, ctx: Context) => {
        const { host, cacheDir: folder } = runtime.value;
        cacheDir = folder;
        await reader.refresh(manual, show, async () => {
          const projects = (await host.root(projectsHere, ctx)).map(({ folder }) => folder);
          const clones = await clonesIn(rootsOf(projects));
          await host.root(
            (root) =>
              loadTokens(
                clones.map((it) => it.host),
                root,
              ),
            ctx,
          );
          return { clones, projects };
        });
        return null;
      };
      /** Does it, and shows what came of it. What starts something is read again at once: the page would wait for its next turn. */
      const act = async <T>(what: () => Promise<T>) => {
        const done = await what().catch(refused);
        show(reader.snapshot);
        return done;
      };
      return {
        repos: self.derive([parts.repos], ([it]) => it),
        changes: self.derive([parts.changes], ([it]) => it),
        running: self.derive([parts.running], ([it]) => it),
        problems: self.derive([parts.problems], ([it]) => it),
        checkedAt: self.derive([parts.checkedAt], ([it]) => it),
        refresh: ({ manual }, ctx) => refresh(manual, ctx),
        connect: async ({ host: site, token }, ctx) => {
          // Only to a site the page asks about: never to one that the page names itself.
          if (!reader.snapshot.problems.some((it) => it.host === site && it.why === "signedOut")) throw forbidden("pipelines: no such site");
          await checkToken(site, token, await proxy());
          await runtime.value.host.root(async (root) => (await root.get(SiteTokens, {})).keep({ thing: await thePage(root), host: site, token }, root), ctx);
          tokens.set(site, token);
          reader.signedIn(site);
          show(reader.snapshot);
          return null;
        },
        pipeline: ({ repo, pipeline }) => reader.pipeline(repo, pipeline).catch(refused),
        logs: async ({ repo, pipeline }) => ({ logs: await reader.logs(repo, pipeline).catch(refused) }),
        log: async ({ repo, pipeline, job }) => ({ log: await reader.log(repo, pipeline, job).catch(refused) }),
        day: async ({ repo, day }) => ({ runs: reader.day(repo, day) }),
        merge: ({ change }) => act(() => reader.merge(change)).then(() => null),
        mergeBots: ({ repo }) => act(() => reader.mergeBots(repo)),
        rebase: ({ change }, ctx) => act(() => reader.rebase(change)).then(() => refresh(false, ctx)),
        rerun: ({ repo, pipeline }, ctx) => act(() => reader.retry(repo, pipeline)).then(() => refresh(false, ctx)),
        askPi: async ({ repo, change, pipeline, about }, ctx) => {
          const task = await taskFor(reader as Reader, { repo, change, pipeline, about }).catch(refused);
          const here = await runtime.value.host.root(async (root) => ({ machine: await thisDevice(root), projects: await projectsHere(root) }), ctx);
          return { session: await startChat(task, here, ctx) };
        },
      };
    },
    { admit: admitOwner },
  );
});

/** Says what is wrong with a token, before it is kept. */
async function checkToken(host: string, token: string, proxy: ProxyVariables) {
  const refuse = (message: MessageData) => invalid("args", "pipelines: the token was not kept", { message });
  const reads = await canRead(host, token, proxy).catch((error) => {
    const signedOut = error instanceof SiteError && error.why === "signedOut";
    throw refuse(signedOut ? messages.message("tokenRefused") : messages.message("noAnswer", host));
  });
  if (!reads) throw refuse(messages.message("tokenScope", isGitHub(host) ? "repo" : "api"));
}

/** Says in the reader's language why GitLab or GitHub did not do it. */
function refused(error: unknown): never {
  if (!(error instanceof SiteError)) throw error;
  const message = error.why === "refused" ? messages.message("refused", error.message) : messages.message("notReached");
  throw invalid("args", `pipelines: ${error.message}`, { message });
}

/** Starts a chat as the person who asks: in the project whose folder this is, else directly in Pi, and always in the repository's folder. */
async function startChat(
  { name, folder, text }: Awaited<ReturnType<typeof taskFor>>,
  here: { machine: MachineId; projects: readonly PiProject[] },
  ctx: Ctx<PiRoamPrincipal>,
) {
  const holds = (outer: string) => folder === outer || folder.startsWith(`${outer}/`);
  const project = here.projects.filter((it) => holds(it.folder)).sort((a, b) => b.folder.length - a.folder.length)[0];
  const make = withTicks(await ctx.get(Workspace, { workspace: project?.workspace ?? PI_WORKSPACE }), "make");
  if (!make) throw forbidden("pipelines: you may not start a chat there");
  const input = folder === "" ? {} : { location: { kind: "folder" as const, location: { machine: here.machine, folder } } };
  const { workspace } = await make.makeWorkspace({ kind: SessionWorkspace.name, name, input }, ctx);
  const things = await ctx.get(ThingsList, { workspace, kind: AgentKind.name, from: "" });
  const row = (await until(things.list, ({ rows }) => rows.length > 0, ctx)).rows[0];
  const agent = row && idOf(AgentKind, row);
  if (!agent) throw forbidden("pipelines: the chat has no agent");
  const main = await until((await ctx.get(AgentKind.contract, { workspace, thing: agent })).main, (key) => key !== null, ctx);
  if (main === null) throw forbidden("pipelines: the chat has no agent");
  const feed = withTicks(await ctx.get(AgentConversation, { session: sessionOf(workspace), conversation: main }), "send");
  if (!feed) throw forbidden("pipelines: you may not write to that chat");
  await feed.submit({ parts: [text], whenBusy: "followUp", requestId: uuidv7() }, ctx);
  return workspace;
}
