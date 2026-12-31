// Pass every text as `--name=text`, so that br never reads it as an option.
import { execFile } from "node:child_process";
import type { Bead, Detail, Group } from "../contract.ts";
import { sessionIn } from "./actor.ts";

export const HUMAN = "human";
const DONE_DAYS = 7;

export class BrError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

export type Br = (folder: string, args: readonly string[], actor?: string) => Promise<unknown>;

export const brAt =
  (program: string, variables: () => NodeJS.ProcessEnv): Br =>
  (cwd, args, actor) =>
    new Promise((resolve, reject) => {
      const all = [...args, "--json", ...(actor ? [`--actor=${actor}`] : [])];
      const env = { ...process.env, ...variables(), NO_COLOR: "1" };
      execFile(program, all, { cwd, env, timeout: 20_000, maxBuffer: 64 * 1024 * 1024 }, (error, stdout, stderr) => {
        if (error) return reject(errorIn(stderr) ?? errorIn(stdout) ?? new BrError("", (stderr.trim() || error.message).split("\n")[0] ?? ""));
        try {
          resolve(JSON.parse(stdout));
        } catch {
          reject(new BrError("", `br gave an answer that is not JSON: ${stdout.slice(0, 200)}`));
        }
      });
    });

function errorIn(text: string): BrError | undefined {
  try {
    const { error } = JSON.parse(text.slice(text.indexOf("{"))) as { error: { code: string; message: string } };
    return new BrError(error.code, error.message);
  } catch {
    return undefined;
  }
}

type Row = {
  id: string;
  title: string;
  status: string;
  priority: number;
  issue_type: string;
  assignee?: string | null;
  labels?: string[];
  updated_at: string;
};
type Link = { id: string; title: string; status: string; dependency_type: string };
export type Shown = Row & {
  description?: string;
  acceptance_criteria?: string;
  design?: string;
  notes?: string;
  close_reason?: string;
  dependencies?: Link[];
  dependents?: Link[];
  comments?: { author: string; text: string; created_at: string }[];
};

export function groupOf({ id, status, labels = [] }: Pick<Row, "id" | "status" | "labels">, ready: ReadonlySet<string>, blocked: ReadonlySet<string>): Group {
  const asks = labels.includes(HUMAN);
  if (asks && status === "in_progress") return "you";
  if (blocked.has(id)) return "blocked";
  if (asks && status === "open") return "you";
  if (status === "in_progress") return "working";
  if (ready.has(id)) return "ready";
  return status === "blocked" ? "blocked" : "later";
}

/** What each bead waits for. br also lists an epic's parts as blockers, so this leaves them out. */
export function blockersOf(
  blocked: readonly { id: string; blocked_by: string[] }[],
  waiting: readonly Pick<Shown, "id" | "dependencies">[],
): ReadonlyMap<string, string[]> {
  const before = new Map(
    waiting.map(({ id, dependencies = [] }) => [id, new Set(dependencies.filter((it) => it.dependency_type !== "parent-child").map((it) => it.id))]),
  );
  return new Map(blocked.map(({ id, blocked_by }) => [id, blocked_by.map((it) => it.replace(/:.*$/, "")).filter((it) => before.get(id)?.has(it))]));
}

export async function readBeads(br: Br, project: string, now = Date.now()): Promise<Bead[]> {
  const [open, ready, blocked, closed] = (await Promise.all([
    br(project, ["list", "--limit=0"]),
    br(project, ["ready", "--limit=0"]),
    br(project, ["blocked", "--limit=0"]),
    br(project, ["list", "--status=closed", "--sort=updated_at", "--limit=200"]),
  ])) as [{ issues: Row[] }, Row[], { issues: { id: string; blocked_by: string[] }[] }, { issues: Row[] }];
  const readyIds = new Set(ready.map(({ id }) => id));
  const blockedIds = new Set(blocked.issues.map(({ id }) => id));
  const waiting = blockedIds.size === 0 ? [] : ((await br(project, ["show", ...blockedIds])) as Shown[]);
  const blockers = blockersOf(blocked.issues, waiting);
  const beadOf = (row: Row, group: Group): Bead => ({
    id: row.id,
    project,
    title: row.title,
    type: row.issue_type,
    priority: row.priority,
    status: row.status,
    assignee: row.assignee ?? "",
    sessions: [...new Set([row.assignee ?? "", ...(row.labels ?? [])].map(sessionIn))].filter(Boolean),
    labels: (row.labels ?? []).filter((label) => sessionIn(label) === ""),
    blockedBy: blockers.get(row.id) ?? [],
    group,
    updatedAt: row.updated_at,
  });
  const lately = closed.issues.filter(({ updated_at }) => now - Date.parse(updated_at) < DONE_DAYS * 86_400_000);
  return [
    ...open.issues
      .map((row) => beadOf(row, groupOf(row, readyIds, blockedIds)))
      .sort((a, b) => a.priority - b.priority || b.updatedAt.localeCompare(a.updatedAt)),
    ...lately.map((row) => beadOf(row, "done")).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
  ];
}

export async function showBead(br: Br, project: string, id: string): Promise<Detail> {
  const [bead] = (await br(project, ["show", id])) as Shown[];
  if (!bead) throw new BrError("ISSUE_NOT_FOUND", `${id} is gone`);
  const linked = (links: Link[] = [], type: string) =>
    links.filter((link) => link.dependency_type === type).map(({ id, title, status }) => ({ id, title, status }));
  return {
    title: bead.title,
    status: bead.status,
    description: bead.description ?? "",
    acceptance: bead.acceptance_criteria ?? "",
    design: bead.design ?? "",
    notes: bead.notes ?? "",
    closeReason: bead.close_reason ?? "",
    updatedAt: bead.updated_at,
    parents: linked(bead.dependencies, "parent-child"),
    blockers: linked(bead.dependencies, "blocks").filter(({ status }) => status !== "closed"),
    unblocks: linked(bead.dependents, "blocks").filter(({ status }) => status !== "closed"),
    children: linked(bead.dependents, "parent-child"),
    comments: (bead.comments ?? []).map(({ author, text, created_at }) => ({ author, text, at: created_at })),
  };
}
