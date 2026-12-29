import {
  appendedPath,
  type Context,
  type Contract,
  forbidden,
  type Host,
  Me,
  NO_THING,
  NO_TIME,
  type ParamsOf,
  PI_WORKSPACE,
  type PiRoamPrincipal,
  type Reference,
  RolePlaces,
  type SessionId,
  ShareList,
  sleep,
  ThingsList,
  until,
} from "@earendil-works/pi-roam/v1";
import { Files } from "@earendil-works/pi-roam/v1/files";
import { type ConversationKey, inputAuthor, saidParts } from "@earendil-works/pi-roam/v1/harness";
import { SessionSearch } from "@earendil-works/pi-roam/v1/search";
import { AgentConversation, AgentKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import type { EntryId, EntryRecord } from "@earendil-works/pi-roam/v1/worker";
import type { ReadAnswer, RemoteSession } from "./contract.ts";
import { originIn, repoOf } from "./repo.ts";

type RemoteHost = Host<PiRoamPrincipal>;
/** The most text one read answers. */
export const READ_BUDGET = 30_000;

/** Uses an object of another Pi, then lets go of it. */
async function using<C extends Contract, T>(
  host: RemoteHost,
  contract: C,
  params: ParamsOf<C>,
  ctx: Context,
  use: (ref: Reference<C>) => Promise<T>,
): Promise<T> {
  const ref = await host.get(contract, params, ctx);
  try {
    return await use(ref);
  } finally {
    ref.release();
  }
}
const now = () => true;

/** Who this Pi's owner is there. */
export const personOn = (host: RemoteHost, ctx: Context) =>
  using(host, Me, {}, ctx, async (ref) => {
    const me = await until(ref.me, now, ctx);
    return me.kind === "person" ? me.person : "";
  });

/** Whose Pi it is, as a session shared there says: its owner has access to each. */
export const ownerOf = (host: RemoteHost, session: string, ctx: Context) =>
  using(host, ShareList, { workspace: session as SessionId, thing: NO_THING }, ctx, async (ref) => {
    const { rows } = await until(ref.list, now, ctx);
    return rows.find((row) => row.owner)?.name.trim();
  });

export type Place = {
  workspace: string;
  name: string;
  path: { workspace: string; name: string }[];
  activity?: Pick<RemoteSession, "touchedAt" | "attention"> | undefined;
};
/** Where a session is, its path starting at the Pi and ending at itself. */
function projectIn(path: Place["path"]): RemoteSession["project"] {
  const above = path.length > 2 ? path.at(-2) : undefined;
  return above ? { id: above.workspace, name: above.name } : null;
}

/** The sessions as the sidebar shows them, the newest first. Roam names a session after its first message, however long. */
export const sessionsOf = (rows: readonly Place[]): RemoteSession[] =>
  rows
    .map(({ workspace, name, path, activity }) => ({
      session: workspace,
      name: name.replace(/\s+/g, " ").trim(),
      project: projectIn(path),
      touchedAt: activity?.touchedAt ?? NO_TIME,
      attention: activity?.attention ?? ("none" as const),
      repo: null,
    }))
    .sort((a, b) => b.touchedAt - a.touchedAt);

/** Tells `changed` the sessions the owner may see on another Pi, now and at every change, until `ended` settles. */
export function followSessions(host: RemoteHost, ended: Promise<unknown>, changed: (rows: readonly Place[]) => void, ctx: Context) {
  const params = { under: PI_WORKSPACE, kind: SessionWorkspace.name, containers: false, makes: "", activity: true };
  return using(host, RolePlaces, params, ctx, async (ref) => {
    const watch = await ref.list.watch(ctx);
    let failed: (error: unknown) => void = () => {};
    const failure = new Promise<never>((_, reject) => {
      failed = reject;
    });
    changed(watch.value.rows);
    watch.start(async (call) => (call.kind === "failed" ? failed(call.error) : changed(call.value.rows)));
    try {
      await Promise.race([ended, failure]);
    } finally {
      await watch.stop();
    }
  });
}

export const searchMessages = (host: RemoteHost, query: string, limit: number, ctx: Context) =>
  using(host, SessionSearch, {}, ctx, (ref) => ref.search({ query, limit }, ctx));

async function agentOf(host: RemoteHost, session: SessionId, ctx: Context): Promise<ParamsOf<typeof AgentKind.contract>> {
  const thing = await using(host, ThingsList, { workspace: session, kind: AgentKind.name, from: "here" }, ctx, async (ref) => {
    const { rows } = await until(ref.list, now, ctx);
    return rows.find((row) => row.letIn && !row.hidden)?.thing;
  });
  if (!thing) throw forbidden("Can't open this session. It was deleted, or you have no access.");
  return { workspace: session, thing } as ParamsOf<typeof AgentKind.contract>;
}

async function mainOf(host: RemoteHost, session: SessionId, ctx: Context): Promise<ConversationKey> {
  const agent = await agentOf(host, session, ctx);
  const main = await using(host, AgentKind.contract, agent, ctx, (ref) => until(ref.main, (key) => key !== null, ctx));
  if (!main) throw forbidden("This session has no messages yet.");
  return main;
}

/** Where a session works, `null` for nowhere, and its main conversation, if it has one yet. */
export const placeOf = async (host: RemoteHost, session: SessionId, ctx: Context) =>
  using(host, AgentKind.contract, await agentOf(host, session, ctx), ctx, async (ref) => {
    const [location, main] = await Promise.all([until(ref.location, now, ctx), until(ref.main, now, ctx)]);
    return { location, main };
  });

/** What is known of the repositories of a Pi's sessions, when each session was asked, and the main conversations it told. */
export type RepoReads = { said: Map<string, string | null>; askedAt: Map<string, number>; mains: Map<SessionId, ConversationKey> };
/** How many sessions are asked at once, for how long, and after what time again: a session can move to another folder. */
const REPOS_AT_ONCE = 8;
const REPO_WAIT = 20_000;
const REPO_AGAIN = 300_000;
/** The most text of a git config read here. */
const CONFIG_MAX = 65_536;

/** Asks the sessions of another Pi that were not asked for a while which repository they work in. */
export async function readRepos(host: RemoteHost, sessions: readonly string[], { said, askedAt, mains }: RepoReads, ctx: Context): Promise<void> {
  const asked = sessions.filter((session) => Date.now() - (askedAt.get(session) ?? 0) > REPO_AGAIN);
  for (const session of asked) askedAt.set(session, Date.now());
  const answers: (readonly [string, string | null | undefined])[] = [];
  for (let i = 0; i < asked.length; i += REPOS_AT_ONCE)
    answers.push(
      ...(await Promise.all(
        asked.slice(i, i + REPOS_AT_ONCE).map(async (session) => {
          const late = sleep(REPO_WAIT, ctx).then(() => undefined);
          return [session, await Promise.race([readRepo(host, session as SessionId, mains, ctx), late]).catch(() => undefined)] as const;
        }),
      )),
    );
  // All together: a session takes the repository of the others in its project only when all of them have answered.
  for (const [session, repo] of answers) if (repo !== undefined) said.set(session, repo);
}

/**
 * The repository a session of another Pi works in: `null` for one with no remote, `undefined` when its folder does not
 * say. People with Read there reach only the session's own folder, so a worktree or a folder inside a repository does not.
 */
async function readRepo(host: RemoteHost, session: SessionId, mains: RepoReads["mains"], ctx: Context): Promise<string | null | undefined> {
  const { location: at, main } = await placeOf(host, session, ctx);
  // A read of the session then starts at once.
  if (main) mains.set(session, main);
  const path = at && appendedPath(at.folder, ".git/config");
  if (!path) return undefined;
  const config = await using(host, Files, { workspace: session, machine: at.machine }, ctx, (files) => files.read({ path }, ctx));
  if (config.kind !== "text" || config.text.length > CONFIG_MAX) return undefined;
  // The address may hold a token: only the repository's name leaves this function.
  return repoOf(originIn(config.text) ?? "") ?? null;
}

/** The newest messages of a conversation, the session's main one unless named, or those before `before`. */
export async function readSession(
  host: RemoteHost,
  {
    session,
    conversation,
    before,
    limit = 30,
  }: { session: SessionId; conversation?: ConversationKey | undefined; before?: EntryId | undefined; limit?: number | undefined },
  mains: Map<SessionId, ConversationKey>,
  ctx: Context,
): Promise<ReadAnswer> {
  const known = mains.get(session);
  const main = async () => {
    const found = await mainOf(host, session, ctx);
    mains.set(session, found);
    return found;
  };
  const key = conversation ?? known ?? (await main());
  const page = await using(host, AgentConversation, { session, conversation: key }, ctx, (ref) => {
    if (!ref.entries) throw forbidden("You have no access to this session. Ask its owner to share it.");
    return ref.entries({ ...(before === undefined ? {} : { maxEntry: (before - 1) as EntryId }), order: "descending", limit }, ctx);
  });
  // A session's main conversation hardly ever changes, and asking for it takes as long as the read: look again for the next one.
  if (!conversation && known) void main().catch(() => mains.delete(session));
  // The page asked for the newest, and holds them oldest first.
  return quoted(
    (page.items as EntryRecord[]).toSorted((a, b) => b.id - a.id),
    page.more,
  );
}

/** What people and agents said in `records`, given newest first, within the budget and oldest first. */
export function quoted(records: readonly EntryRecord[], more: boolean): ReadAnswer {
  const entries: ReadAnswer["entries"] = [];
  let room = READ_BUDGET;
  let oldest: EntryId | undefined;
  for (const record of records) {
    const said = saidIn(record);
    if (said && said.text.length > room) {
      if (entries.length) return { entries: entries.reverse(), ...(oldest === undefined ? {} : { before: oldest }), truncated: true };
      entries.push({ ...said, text: said.text.slice(0, room).toWellFormed() });
      return { entries, before: record.id, truncated: true };
    }
    if (said) {
      entries.push(said);
      room -= said.text.length;
    }
    oldest = record.id;
  }
  return { entries: entries.reverse(), ...(more && oldest !== undefined ? { before: oldest } : {}), truncated: false };
}

function saidIn(record: EntryRecord): ReadAnswer["entries"][number] | undefined {
  const message = record.model?.[0];
  if (message?.role === "user") {
    const author = inputAuthor(record);
    const parts =
      typeof message.content === "string" ? [{ type: "text" as const, text: message.content }] : author ? saidParts(message.content, record) : message.content;
    const text = parts.map((part) => (part.type === "text" ? part.text : "[image]")).join("\n");
    return { entry: record.id, role: "user", ...(author ? { author: author.name } : {}), text };
  }
  if (message?.role !== "assistant") return undefined;
  const text = message.content.flatMap((part) => (part.type === "text" ? [part.text] : [])).join("\n");
  const tools = message.content.flatMap((part) => (part.type === "toolCall" ? [part.name] : []));
  return text || tools.length ? { entry: record.id, role: "assistant", text, ...(tools.length ? { tools } : {}) } : undefined;
}
