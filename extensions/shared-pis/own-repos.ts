import { type Context, PI_WORKSPACE, SelectionList, type SessionId, sleep, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import type { Location } from "@earendil-works/pi-roam/v1/harness";
import { type ServerRuntime, Things } from "@earendil-works/pi-roam/v1/server";
import { type MachineKeep, reachMachine } from "@earendil-works/pi-roam/v1/server/environments";
import { nearestDefaults } from "@earendil-works/pi-roam/v1/server/sessions";
import { sharedPis as plugin } from "./plugin.ts";
import { placeOf } from "./remote.ts";
import { repoOf } from "./repo.ts";

const GIT_SECONDS = 10;
const ASK_WAIT = 20_000;
const READ_AGAIN = 60_000;
type Own = { host: ServerRuntime["host"]; machines: MachineKeep };

export const OwnProjects = plugin.selection("own-projects", { kinds: [Project], depth: "below", sort: [] });

async function repoAt({ host, machines }: Own, workspace: WorkspaceId, { machine, folder }: Location, ctx: Context): Promise<string | undefined> {
  let out = "";
  const onOutput = (text: string, _ctx: Context, { stream }: { stream: string }) => {
    if (stream === "stdout") out += text;
  };
  const asked = host.root(async (root) => {
    const at = await reachMachine(await root.get(Things, {}), machines, workspace, machine, root);
    return at?.env.exec(["git", "remote", "get-url", "origin"], { cwd: folder, timeout: GIT_SECONDS, onOutput }, root);
  }, ctx);
  const ran = await Promise.race([asked, sleep(ASK_WAIT, ctx)]);
  if (!ran?.ok) throw Error("git can't be asked");
  return repoOf(out);
}

export async function repoOfSession(own: Own, session: SessionId, ctx: Context): Promise<string | undefined> {
  const { location: at } = await placeOf(own.host, session, ctx);
  return at ? repoAt(own, session, at, ctx) : undefined;
}

type Repos = Readonly<Record<string, string>>;
async function reposOf(own: Own, projects: readonly WorkspaceId[], known: Repos, ctx: Context): Promise<Repos> {
  const found = await Promise.all(
    projects.map(async (project) => {
      const repo = await own.host
        .root((root) => nearestDefaults(project, root), ctx)
        .then(({ location }) => (location?.kind === "folder" ? repoAt(own, project, location.location, ctx) : undefined))
        .catch(() => known[project]);
      return repo ? [[project, repo] as const] : [];
    }),
  );
  return Object.fromEntries(found.flat());
}

/** Calls `changed` when projects change, and every minute, because a changed git remote sends no event. */
export function followOwnRepos(own: () => Own, changed: (repos: Repos) => void, ctx: Context): Promise<void> {
  return own().host.root(async (root) => {
    const projects = await root.get(SelectionList, { screen: OwnProjects.name, selection: OwnProjects.name, workspace: PI_WORKSPACE });
    let wake = () => {};
    const followed = await projects.list.watch(root);
    followed.start(async () => wake());
    try {
      for (let known: Repos = {}; ; ) {
        const again = new Promise<void>((next) => {
          wake = next;
        });
        while (followed.value.moreAfter) await projects.more(root);
        const rows = followed.value.rows.map(({ row }) => row as WorkspaceId);
        known = await reposOf(own(), rows, known, root);
        changed(known);
        await Promise.race([again, sleep(READ_AGAIN, root)]);
      }
    } finally {
      await followed.stop();
      projects.release();
    }
  }, ctx);
}
