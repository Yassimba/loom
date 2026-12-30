import { batches, leaveOut, notOwn } from "./files.ts";
import {
  type Answer,
  type Change,
  type Counted,
  type Counts,
  countFiles,
  failure,
  type Machine,
  notAtAll,
  notFound,
  output,
  plain,
  type Request,
  summarize,
  within,
} from "./tokei.ts";

type Changed = { before: boolean; after: boolean; added: number; removed: number };

const isFile = (mode: string) => mode.startsWith("100");

/** The files in what `git diff --raw --numstat -z` prints: `:<mode> <mode> … <status>`, the path, then `<added>\t<removed>\t<path>`. */
function parseDiff(diff: string): Map<string, Changed> {
  const changes = new Map<string, Changed>();
  const parts = diff.split("\0");
  for (let at = 0; at < parts.length; at++) {
    const part = parts[at] ?? "";
    if (part.startsWith(":")) {
      const [before = "", after = ""] = part.slice(1).split(" ");
      const path = parts[++at] ?? "";
      if (isFile(before) || isFile(after)) changes.set(path, { before: isFile(before), after: isFile(after), added: 0, removed: 0 });
    } else {
      const [, added, removed, path = ""] = part.match(/^(\d+|-)\t(\d+|-)\t(.*)$/s) ?? [];
      const change = changes.get(path);
      if (change) Object.assign(change, { added: Number(added) || 0, removed: Number(removed) || 0 });
    }
  }
  return changes;
}

/** `a` and `times` b. */
export const plus = (a: Counts, b: Counts, times = 1): Counts => ({
  lines: a.lines + times * b.lines,
  code: a.code + times * b.code,
  comments: a.comments + times * b.comments,
  blanks: a.blanks + times * b.blanks,
});

export async function countChanges({ paths, exclude, detailed, since }: Required<Request>, { run, tempDir, remove }: Machine): Promise<Answer<Change>> {
  const git = (...args: string[]) => output(run, ["git", ...args]);
  /** What git prints, or `error` when it refuses; a git that is not there stays that. */
  const gitOr = (error: (said: string) => Error, ...args: string[]) =>
    git(...args).catch((cause: Error) => {
      throw cause.message.startsWith("git_missing") ? cause : error(cause.message);
    });

  // One line each: the last is empty in the repository's own folder.
  const [root = "", inside = ""] = (
    await gitOr(
      (said) => failure("not_a_repository", `\`since\` needs git, which says: ${said}`, "Leave out `since` to count what is there now."),
      "rev-parse",
      "--show-toplevel",
      "--show-prefix",
    )
  ).split(/\r?\n/);
  const unknown = () => failure("unknown_commit", `git knows no commit, tag or branch "${since}".`, "Find one with `git branch --all` or `git log --oneline`.");
  const commit = (await gitOr(unknown, "rev-parse", "--verify", "--quiet", "--end-of-options", `${since}^{commit}`)).trim();
  const base = (await git("merge-base", commit, "HEAD").catch(() => commit)).trim();

  const where = ["--", ...paths.map((path) => `:(literal)${path}`), ...leaveOut(exclude)];
  const outside = (said: string) =>
    /outside repository/.test(said)
      ? failure("path_outside_repository", "With `since`, each path must be in the git repository of the working folder.", `git says: ${said}`)
      : new Error(said);
  const diff = ["diff", "--raw", "--numstat", "-z", "--no-renames", "--no-relative", "--no-textconv", base];
  const changes = parseDiff(await gitOr(outside, ...diff, ...where));
  const untracked = (await git("ls-files", "--others", "--exclude-standard", "--full-name", "-z", ...where)).split("\0");
  // A folder is a repository of its own.
  const created = new Set(untracked.filter((path) => path && !path.endsWith("/")));
  for (const path of created) changes.set(path, { before: false, added: 0, removed: 0, ...changes.get(path), after: true });

  // No change at a path is an answer only when there is something at that path.
  for (const path of paths) {
    const there = ["--", `:(literal)${path}`];
    const isThere =
      path === "." || (await git("ls-files", "--cached", "--others", "--directory", ...there)) || (await git("diff", "--name-only", base, ...there));
    if (!isThere) throw notFound(path);
  }

  const count = async (folder: string, side: "before" | "after") => {
    const files = [...changes].flatMap(([path, change]) => (change[side] ? [path] : []));
    const counted = new Map<string, { language: string; counts: Counts }>();
    for (const batch of batches(files, folder.length + 4)) {
      const some = await countFiles(
        run,
        batch.map((path) => `${folder}/${path}`),
      );
      for (const { file, ...rest } of some) counted.set(file.slice(folder.length + 1), rest);
    }
    return counted;
  };

  const after = await count(root, "after");
  let before: typeof after = new Map();
  const old = [...changes].flatMap(([path, change]) => (change.before ? [path] : []));
  if (old.length > 0) {
    const folder = (await tempDir()).replaceAll("\\", "/");
    try {
      // A clone that borrows this repository's objects: the checkout, index and worktrees of the person stay untouched.
      const clone = `${folder}/before`;
      await git("clone", "--quiet", "--shared", "--no-checkout", root, clone);
      for (const batch of batches(old, 3))
        await git("-C", clone, "-c", "core.hooksPath=/dev/null", "--literal-pathspecs", "checkout", "--quiet", base, "--", ...batch);
      before = await count(clone, "before");
    } finally {
      await remove(folder);
    }
  }

  // Git names files from the top of the repository. Answers name them from the working folder, so they work as `paths`.
  const up = "../".repeat(inside.split("/").length - 1);
  const fromHere = (path: string) => (path.startsWith(inside) ? path.slice(inside.length) : up + path);
  /** Without the folder that was asked for, so that what is asked by name counts as own. */
  const unasked = (file: string) => paths.map((path) => within(plain(path), file)).find((rest) => rest !== undefined) ?? file;
  const other = await notOwn(
    run,
    root,
    [...changes.keys()].map((path) => ({ path, name: unasked(fromHere(path)) })),
  );
  const uncounted: string[] = [];
  const files = [...changes].flatMap(([path, { added, removed }]): Counted<Change>[] => {
    const [was, is] = [before.get(path), after.get(path)];
    const language = is?.language ?? was?.language;
    if (language === undefined) uncounted.push(fromHere(path));
    if (language === undefined) return [];
    const net = plus(is?.counts ?? notAtAll, was?.counts ?? notAtAll, -1);
    // Git has no numbers for a file it does not track.
    const row = { added: created.has(path) ? (is?.counts.lines ?? 0) : added, removed, net };
    const file = fromHere(path);
    return [{ language, file, own: !other.has(path) || unasked(file) === "", row }];
  });
  const answer = summarize<Change>(files, {
    paths,
    zero: { added: 0, removed: 0, net: notAtAll },
    add: (a, b) => ({ added: a.added + b.added, removed: a.removed + b.removed, net: plus(a.net, b.net) }),
    size: ({ added, removed }) => added + removed,
    detailed,
    uncounted,
  });
  const short = base.slice(0, 9);
  return { since: base === commit ? short : `${short}, where the current branch left ${since}`, ...answer };
}
