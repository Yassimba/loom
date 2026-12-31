// The worker's side of the pane: orders the files, explains lines, saves edits and asks language servers.
import { appendedPath, type Context, PluginError, pathBelow } from "@earendil-works/pi-roam/v1";
import type { ConversationKey, Location } from "@earendil-works/pi-roam/v1/harness";
import type { ChangedFile, VcsRange } from "@earendil-works/pi-roam/v1/vcs";
import type { OpenHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { ask } from "./ask.ts";
import { changedFile, type Review, rangeOf, readFiles, readPatch } from "./changes.ts";
import type { LanguageServers } from "./lsp.ts";
import type { Looked, Want } from "./own.ts";
import { codeView } from "./plugin.ts";
import { pathsFromGit } from "./src/file-tree.ts";
import { explainPrompt, ORDER_MAX, ORDER_MIN, orderFrom, orderPrompt, type ToOrder } from "./src/prompts.ts";
import { type Order, rankOf } from "./src/rank.ts";

type Sources = {
  readonly harness: () => OpenHarness | undefined;
  /** As the agents of this session. */
  readonly withReview: <T>(use: (review: Review, context: Context) => Promise<T>, context: Context) => Promise<T>;
  readonly servers: () => LanguageServers;
};
type At = { readonly conversation: ConversationKey; readonly path: string };

const PATCHES_AT_ONCE = 8;
/** A larger change is mostly generated text or data. */
const ORDER_LINES_MAX = 5000;
/** The most files that are listed: more would be slow to send to a phone. */
const FILES_MAX = 20_000;
/** What Windows programs put before a text. */
const BYTE_ORDER_MARK = "\uFEFF";

const refused = (name: string, message: string) => new PluginError(codeView.id(name), message);

export function paneHelper({ harness, withReview, servers }: Sources) {
  const openHarness = (): OpenHarness => {
    const open = harness();
    if (!open) throw refused("starting", "This chat is still starting. Try again.");
    return open;
  };
  const locationOf = async (conversation: ConversationKey, context: Context) => {
    const open = openHarness();
    await open.ready(context);
    const at = await open.location(conversation, context);
    if (!at) throw refused("no-folder", "This chat doesn't work in a folder.");
    return at;
  };
  const repositoryOf = async (conversation: ConversationKey, context: Context) => {
    const at = await locationOf(conversation, context);
    const read = await withReview((review, ctx) => review.stack({ at }, ctx), context);
    const root = read.kind === "repository" ? read.stack.root : at.folder;
    const env = await openHarness().env({ machine: at.machine, folder: root }, context);
    if (!env) throw refused("no-folder", "This chat doesn't work in a folder.");
    return { at, root, env };
  };
  /** A file of the repository that the agent works in. `full`: where it really is, which must be in there too. */
  const fileAt = async (conversation: ConversationKey, path: string, context: Context) => {
    const { at, root, env } = await repositoryOf(conversation, context);
    const named = appendedPath(root, path);
    if (named === undefined) throw refused("outside", `${path} is not in this repository.`);
    const [realRoot, real] = await Promise.all([env.canonicalPath(root, context), env.canonicalPath(named, context)]);
    // A deleted file is nowhere. Who needs its text finds that out.
    if (real.ok && (!realRoot.ok || pathBelow(realRoot.value, real.value) === undefined)) throw refused("outside", `${path} is not in this repository.`);
    return { env, full: real.ok ? real.value : named, project: `${at.machine} ${root}` };
  };
  const toOrder = async (at: Location, range: VcsRange, context: Context) =>
    withReview(async (review, ctx): Promise<ToOrder[]> => {
      const { files } = await readFiles(review, at, range, [], ctx);
      if (files.length < ORDER_MIN || files.length > ORDER_MAX) return [];
      const read = async (file: ChangedFile) => ({ ...file, patch: isWorthReading(file) ? (await readPatch(review, at, range, file, ctx)).text : "" });
      const patches: ToOrder[] = [];
      for (let from = 0; from < files.length; from += PATCHES_AT_ONCE)
        patches.push(...(await Promise.all(files.slice(from, from + PATCHES_AT_ONCE).map(read))));
      return patches;
    }, context);

  return {
    order: async ({ conversation, range }: { conversation: ConversationKey; range: VcsRange }, context: Context): Promise<{ order?: Order }> => {
      const files = await toOrder(await locationOf(conversation, context), range, context);
      if (files.length === 0) return {};
      const answer = await ask(openHarness(), conversation, orderPrompt(files));
      const paths = files.map(({ path }) => path);
      const order = orderFrom(answer, paths);
      return order ? { order } : {};
    },
    explain: async ({ conversation, path, lines, question }: At & { lines: string; question?: string }, context: Context) => {
      const { env, full } = await fileAt(conversation, path, context);
      const read = await env.readTextFile(full, context);
      // A deleted file has only its lines.
      const file = read.ok ? read.value : undefined;
      return { text: await ask(openHarness(), conversation, explainPrompt({ path, lines, file, question })) };
    },
    save: async ({ conversation, path, was, text }: At & { was: string; text: string }, context: Context) => {
      const { env, full } = await fileAt(conversation, path, context);
      const at = await locationOf(conversation, context);
      const isUncommitted = await withReview(async (review, ctx) => {
        const read = await review.stack({ at }, ctx);
        const range = read.kind === "repository" && rangeOf(read.stack, "uncommitted");
        return range && (await changedFile(review, at, range, [path], ctx)).file !== undefined;
      }, context);
      if (!isUncommitted) throw refused("committed", `${path} has no uncommitted changes any more, so it can't be saved here.`);
      const read = await env.readBinaryFile(full, context);
      if (!read.ok) throw refused("unreadable", `Can't read ${path}: ${read.error.message}`);
      const now = new TextDecoder("utf-8", { ignoreBOM: true }).decode(read.value);
      const mark = now.startsWith(BYTE_ORDER_MARK) ? BYTE_ORDER_MARK : "";
      if (now.slice(mark.length) !== was) return { kind: "changedMeanwhile" as const };
      // shortcut: a write of the agent in the instant after the check above is lost. Take Pi's queue of file edits once plugins can reach it.
      const written = await env.writeFile(full, mark + text, context);
      if (!written.ok) throw refused("unwritable", `Can't save ${path}: ${written.error.message}`);
      return { kind: "saved" as const };
    },
    files: async ({ conversation }: { conversation: ConversationKey }, context: Context) => {
      const { env } = await repositoryOf(conversation, context);
      let output = "";
      const command = ["git", "ls-files", "-t", "-z", "--cached", "--others", "--deleted", "--exclude-standard"];
      const ran = await env.exec(command, { onOutput: (chunk) => (output += chunk) }, context);
      if (!ran.ok) throw refused("unlisted", `Can't list the files: ${ran.error.message}`);
      const paths = pathsFromGit(output);
      return { paths: paths.slice(0, FILES_MAX), cut: paths.length > FILES_MAX };
    },
    look: async ({ conversation, path, ...spot }: At & { line: number; column: number; want: Want }, context: Context): Promise<Looked> => {
      const { env, full, project } = await fileAt(conversation, path, context);
      return servers().look({ env, project, path: full, ...spot }, context);
    },
  };
}

const isWorthReading = ({ path, status, binary, additions, deletions }: ChangedFile) =>
  !binary && status !== "deleted" && rankOf(path) !== "generated" && additions + deletions < ORDER_LINES_MAX;
