import {
  type Ctx,
  constant,
  contribute,
  defineFacet,
  forbidden,
  idOf,
  invalid,
  isChordError,
  type MessageData,
  PI_WORKSPACE,
  type PiRoamPrincipal,
  SelectionList,
  type SessionId,
  sessionOf,
  ThingsList,
  type TypedPath,
  until,
  uuidv7,
  Workspace,
  type WorkspaceId,
  withTicks,
} from "@earendil-works/pi-roam/v1";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { mentionPart } from "@earendil-works/pi-roam/v1/mentions";
import { admitOwner, OneThing, ServerRuntime, serveSelections, thingServer } from "@earendil-works/pi-roam/v1/server";
import { nearestDefaults } from "@earendil-works/pi-roam/v1/server/sessions";
import { ShellVariableFollowers } from "@earendil-works/pi-roam/v1/server/shell-env";
import { AgentConversation, AgentKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { type Bead, type BeadProject, Beads, LiveSessions, PageKind, Projects, type Snapshot } from "./contract.ts";
import { BeadMention, type BeadSubject, labelOf } from "./mention.ts";
import { messages } from "./messages.ts";
import { beads as plugin } from "./plugin.ts";
import { actorOf, sessionIn } from "./src/actor.ts";
import { type Br, BrError, brAt, HUMAN, readBeads, showBead } from "./src/br.ts";
import { isOfBd, nearestBeadsFolder, readUnchanged, stampOf } from "./src/folders.ts";
import { canInstall, findProgram, install } from "./src/program.ts";

type Root = Ctx<PiRoamPrincipal>;
type PiProject = { readonly workspace: WorkspaceId; readonly name: string; readonly folder: string };

/** Variables that br and curl need from the login shell. A server started from the Dock does not have them. */
const VARIABLES = ["PATH", "HTTPS_PROXY", "https_proxy", "NO_PROXY", "no_proxy"];
const NAME_MAX = 80;
/** Read again after this time, because a bead can become ready without a write, for example when a date passes. */
const AGAIN_MS = 5 * 60_000;

const thisDevice = async (root: Root) => (await root.get(OneThing, { kind: ThisDevice.name })).thing.value as MachineId;

async function projectsHere(root: Root): Promise<PiProject[]> {
  const device = await thisDevice(root);
  const list = await root.get(SelectionList, { screen: Projects.name, selection: Projects.name, workspace: PI_WORKSPACE });
  const followed = await list.list.watch(root);
  try {
    while (followed.value.moreAfter) await list.more(root);
    const found = await Promise.all(
      followed.value.rows.map(async ({ row, name }) => {
        const workspace = row as WorkspaceId;
        const { location } = await nearestDefaults(workspace, root);
        return location?.kind === "folder" && location.location.machine === device ? [{ workspace, name, folder: location.location.folder }] : [];
      }),
    );
    return found.flat();
  } finally {
    await followed.stop();
    list.release();
  }
}

function byHolder(projects: readonly PiProject[]): BeadProject[] {
  const found = new Map<string, BeadProject>();
  for (const { workspace, name, folder } of projects) {
    const holder = nearestBeadsFolder(folder);
    if (holder !== undefined && isOfBd(holder)) continue;
    const at = holder ?? folder;
    const known = found.get(at);
    found.set(at, {
      folder: at,
      name: known?.name ?? name,
      workspaces: [...(known?.workspaces ?? []), workspace],
      hasBeads: holder !== undefined,
      problem: "",
    });
  }
  return [...found.values()];
}

export default defineFacet((host) => {
  serveSelections(host, [Projects, LiveSessions]);
  thingServer(host, PageKind, { implement: () => ({}) });

  const shell = new Map<string, string | undefined>();
  const shellRead = Promise.withResolvers<void>();
  contribute(host, plugin.id("shell"), (self) =>
    self.contribute(ShellVariableFollowers, [
      {
        follower: plugin.id("shell"),
        names: constant(VARIABLES),
        changed: async (name, value) => {
          shell.set(name, value);
          if (VARIABLES.every((it) => shell.has(it))) shellRead.resolve();
        },
        // Pi can't read the shell, so use the server's own variables.
        notFollowed: async (names) => {
          if (names.length > 0) shellRead.resolve();
        },
      },
    ]),
  );
  const variables = (): NodeJS.ProcessEnv => Object.fromEntries(VARIABLES.flatMap((name) => (shell.get(name) ? [[name, shell.get(name)]] : [])));

  const kept = new Map<string, { readonly stamp: string; readonly at: number; readonly beads: Bead[]; readonly problem: string }>();
  let snapshot: Snapshot = { machine: "", program: "unknown", projects: [], beads: [], readAt: 0 };
  let br: Br | undefined;
  let reading: Promise<void> | undefined;

  const readFolder = async (run: Br, folder: string) => {
    const known = kept.get(folder);
    if (known && known.problem === "" && Date.now() - known.at < AGAIN_MS && known.stamp === (await stampOf(folder))) return known;
    const next = await readUnchanged(
      () => stampOf(folder),
      () => readBeads(run, folder),
    ).then(
      ({ stamp, value }) => ({ beads: value, problem: "", stamp, at: Date.now() }),
      (error: Error) => ({ beads: known?.beads ?? [], problem: error.message, stamp: "", at: Date.now() }),
    );
    kept.set(folder, next);
    return next;
  };

  const readAll = async (root: Root) => {
    await shellRead.promise;
    const [projects, machine] = await Promise.all([projectsHere(root), thisDevice(root)]);
    const program = findProgram(shell.get("PATH") ?? process.env.PATH ?? "");
    const run = program === undefined ? undefined : brAt(program, variables);
    br = run;
    const all = byHolder(projects);
    const read = await Promise.all(
      all.map(async (it) => (run && it.hasBeads ? { it, ...(await readFolder(run, it.folder)) } : { it, beads: [], problem: "" })),
    );
    snapshot = {
      machine,
      program: run ? "ready" : canInstall() ? "missing" : "unsupported",
      projects: read.map(({ it, problem }) => ({ ...it, problem })),
      beads: read.flatMap(({ beads }) => beads),
      readAt: Date.now(),
    };
  };

  host.serve(
    Beads,
    (_params, principal, _admitted, self) => {
      const runtime = self.registry(ServerRuntime);
      const parts = {
        machine: self.writable(snapshot.machine),
        program: self.writable<Snapshot["program"]>(snapshot.program),
        projects: self.writable<Snapshot["projects"]>(snapshot.projects),
        beads: self.writable<Snapshot["beads"]>(snapshot.beads),
        readAt: self.writable(snapshot.readAt),
      };
      const show = () => {
        for (const part of ["machine", "program", "projects", "beads", "readAt"] as const) {
          if (JSON.stringify(parts[part].value) !== JSON.stringify(snapshot[part])) parts[part].set(snapshot[part] as never);
        }
      };
      const refresh = async (ctx: Root) => {
        reading ??= runtime.value.host.root(readAll, ctx).finally(() => {
          reading = undefined;
        });
        await reading;
        show();
        return null;
      };
      const requireKnownProject = async (folder: string, ctx: Root) => {
        const find = () => snapshot.projects.find((it) => it.folder === folder);
        if (!br || !find()) await refresh(ctx);
        const project = find();
        if (!project || !br) throw forbidden("beads: no project uses this folder, or br is not installed");
        return { run: br, project };
      };
      const change = async (folder: string, args: readonly string[], ctx: Root) => {
        const { run } = await requireKnownProject(folder, ctx);
        const done = await run(folder, args, me).catch(refused);
        await afterWrite(ctx);
        return done;
      };
      const afterWrite = async (ctx: Root) => {
        await reading?.catch(() => undefined);
        await refresh(ctx);
      };
      const beadAt = (project: string, id: string) => {
        const bead = snapshot.beads.find((it) => it.project === project && it.id === id);
        return bead ?? noBead(id);
      };
      const nobodyOn = (project: string, id: string) => ["--assignee=", ...beadAt(project, id).sessions.map((it) => `--remove-label=${actorOf(it)}`)];
      const subjectOf = (project: string, id: string): BeadSubject => ({
        machine: snapshot.machine as MachineId,
        folder: project as BeadSubject["folder"],
        id,
      });
      const tell = async (session: SessionId, bead: Bead, [before, after]: readonly [string, string?], ctx: Root) => {
        const feed = await feedOf(session, ctx);
        const mention = mentionPart(BeadMention, subjectOf(bead.project, bead.id), labelOf(bead.id, bead.title));
        await feed.submit({ parts: [before, mention, ...(after ? [after] : [])], whenBusy: "followUp", requestId: uuidv7() }, ctx);
      };
      /** Tells the first of these chats that still takes messages. */
      const tellOne = async (sessions: Iterable<string>, bead: Bead, words: readonly [string, string?], ctx: Root) => {
        for (const session of sessions as Iterable<SessionId>) {
          try {
            await tell(session, bead, words, ctx);
            return session;
          } catch (error) {
            // The chat is archived or gone.
            if (!isChordError(error, "forbidden")) throw error;
          }
        }
        return undefined;
      };
      const startIn = async (folder: string, id: string, session: SessionId | null, ctx: Root) => {
        const { run, project } = await requireKnownProject(folder, ctx);
        const bead = beadAt(folder, id);
        const chat = session ? { session, undo: async () => {} } : await makeChat(project, bead, snapshot.machine as MachineId, ctx);
        try {
          await run(folder, ["update", id, "--claim"], actorOf(chat.session)).catch(refused);
          try {
            await tell(chat.session, bead, ["Work on "], ctx);
          } catch (error) {
            await run(folder, ["update", id, "--status=open", "--assignee="], me);
            throw error;
          }
        } catch (error) {
          await chat.undo();
          throw error;
        } finally {
          await afterWrite(ctx);
        }
        return { session: chat.session };
      };
      const me = principal.kind === "person" ? principal.name : "pi";

      return {
        machine: self.derive([parts.machine], ([it]) => it),
        program: self.derive([parts.program], ([it]) => it),
        projects: self.derive([parts.projects], ([it]) => it),
        beads: self.derive([parts.beads], ([it]) => it),
        readAt: self.derive([parts.readAt], ([it]) => it),
        refresh: (_args, ctx) => refresh(ctx),
        install: async (_args, ctx) => {
          await install(variables()).catch((error: Error) => {
            throw invalid("args", "beads: br was not installed", { message: messages.message("installFailed", error.message.split("\n")[0] ?? "") });
          });
          return refresh(ctx);
        },
        setUp: async ({ project }, ctx) => {
          const { project: known } = await requireKnownProject(project, ctx);
          if (!known.hasBeads) await change(project, ["init"], ctx);
          return null;
        },
        show: async ({ project, id }, ctx) =>
          showBead((await requireKnownProject(project, ctx)).run, project, id).catch((error) =>
            error?.code === "ISSUE_NOT_FOUND" ? noBead(id) : refused(error),
          ),
        create: async ({ project, title, description, type, priority }, ctx) => {
          const args = ["create", `--title=${title}`, `--description=${description}`, `--type=${type}`, `--priority=${priority}`];
          const { id } = (await change(project, args, ctx)) as { id: string };
          return { id };
        },
        edit: async ({ project, id, updatedAt, title, description, acceptance, priority }, ctx) => {
          const texts = [`--title=${title}`, `--description=${description}`, `--acceptance-criteria=${acceptance}`, `--priority=${priority}`];
          // Without `--force`, br refuses to empty a text or cut it to less than half. `--if-unchanged` still protects changes by others.
          await change(project, ["update", id, ...texts, "--force", `--if-unchanged=${updatedAt}`], ctx);
          return null;
        },
        comment: async ({ project, id, text }, ctx) => {
          await change(project, ["comments", "add", id, `--message=${text}`], ctx);
          return null;
        },
        answer: async ({ project, id, text }, ctx) => {
          const { comments } = await showBead((await requireKnownProject(project, ctx)).run, project, id).catch(refused);
          // An agent asks its question in the last comment.
          const asker = sessionIn(comments.toSorted((a, b) => a.at.localeCompare(b.at)).at(-1)?.author ?? "");
          await change(project, ["comments", "add", id, `--message=${text}`], ctx);
          await change(project, ["update", id, `--remove-label=${HUMAN}`], ctx);
          const bead = beadAt(project, id);
          const chats = new Set([asker, ...bead.sessions].filter(Boolean));
          await tellOne(chats, bead, ["I answered your question on ", `:\n\n${text}`], ctx);
          return null;
        },
        close: async ({ project, id }, ctx) => {
          await change(project, ["close", id], ctx);
          return null;
        },
        reopen: async ({ project, id }, ctx) => {
          await change(project, ["reopen", id], ctx);
          await change(project, ["update", id, ...nobodyOn(project, id)], ctx);
          return null;
        },
        unclaim: async ({ project, id }, ctx) => {
          await change(project, ["update", id, "--status=open", ...nobodyOn(project, id)], ctx);
          return null;
        },
        assign: async ({ project, id, session, on }, ctx) => {
          await requireKnownProject(project, ctx);
          const bead = beadAt(project, id);
          const actor = actorOf(session);
          if (on) {
            const starts = bead.group === "ready" || bead.group === "later";
            await change(project, ["update", id, `--add-label=${actor}`, ...(starts ? ["--status=in_progress"] : [])], ctx);
            return null;
          }
          const isItsOwn = bead.assignee === actor;
          const isLast = bead.sessions.every((it) => it === session) && (isItsOwn || bead.assignee === "");
          const rest = [...(isItsOwn ? ["--assignee="] : []), ...(isLast && bead.status === "in_progress" ? ["--status=open"] : [])];
          await change(project, ["update", id, `--remove-label=${actor}`, ...rest], ctx);
          return null;
        },
        start: ({ project, id, session }, ctx) => startIn(project, id, session, ctx),
        resume: async ({ project, id }, ctx) => {
          await requireKnownProject(project, ctx);
          const bead = beadAt(project, id);
          const session = await tellOne(bead.sessions, bead, ["Go on with "], ctx);
          if (session) return { session };
          await change(project, ["update", id, "--status=open", ...nobodyOn(project, id)], ctx);
          return startIn(project, id, null, ctx);
        },
      };
    },
    { admit: admitOwner },
  );
});

function noBead(id: string): never {
  throw invalid("args", `beads: no ${id}`, { message: messages.message("noBead", id) });
}

function refused(error: unknown): never {
  if (!(error instanceof BrError)) throw error;
  const message: MessageData =
    error.code === "UPDATE_PRECONDITION_FAILED"
      ? messages.message("changed")
      : error.message.includes("already assigned")
        ? messages.message("taken")
        : messages.message("refused", error.message);
  throw invalid("args", `beads: ${error.message}`, { message });
}

const mayNotStart = () => forbidden("beads: you can't start a chat in this project", { message: messages.message("noStart") });

async function makeChat({ workspaces, folder }: BeadProject, { title }: Bead, machine: MachineId, ctx: Root) {
  const project = await ctx.get(Workspace, { workspace: workspaces[0] ?? PI_WORKSPACE }).catch((error) => {
    throw isChordError(error, "forbidden") ? mayNotStart() : error;
  });
  const make = withTicks(project, "make");
  if (!make) throw mayNotStart();
  const location = { kind: "folder" as const, location: { machine, folder: folder as TypedPath } };
  const { workspace } = await make.makeWorkspace({ kind: SessionWorkspace.name, name: title.slice(0, NAME_MAX), input: { location } }, ctx);
  return {
    session: sessionOf(workspace),
    undo: async () => void (await project.archiveWorkspace?.({ workspace, archived: true }, ctx)),
  };
}

async function feedOf(session: SessionId, ctx: Root) {
  const { list } = await ctx.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
  const row = (await until(list, ({ rows }) => rows.length > 0, ctx)).rows[0];
  const agent = row && idOf(AgentKind, row);
  if (!agent) throw mayNotStart();
  const conversation = await until((await ctx.get(AgentKind.contract, { workspace: session, thing: agent })).main, (key) => key !== null, ctx);
  const feed = conversation && withTicks(await ctx.get(AgentConversation, { session, conversation }), "send");
  if (!feed) throw mayNotStart();
  return feed;
}
