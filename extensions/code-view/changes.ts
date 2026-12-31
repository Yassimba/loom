// What of a session's repository a card or the pane shows, read through Pi's own version control.
import { type Context, isFullPath, pathBelow, resolvedPath } from "@earendil-works/pi-roam/v1";
import type { Location } from "@earendil-works/pi-roam/v1/harness";
import type { ChangedFile, ChangedFiles, FilePatch, Stack, StackRead, VcsRange } from "@earendil-works/pi-roam/v1/vcs";

type At = { readonly at: Location };
/** The part of Pi's `Vcs` that this uses. */
export type Review = {
  stack(input: At, ctx: Context): Promise<StackRead>;
  files(input: At & { range: VcsRange; folder?: string }, ctx: Context): Promise<ChangedFiles>;
  patch(input: At & { range: VcsRange; path: string; previous?: string; full?: boolean }, ctx: Context): Promise<FilePatch>;
};

/** `branch`: everything since the base branch, with what is not committed yet. */
export type Scope = "uncommitted" | "branch";
export const SCOPES: readonly Scope[] = ["uncommitted", "branch"];

/** What a scope compares; none when it holds nothing. */
export function rangeOf({ revisions, base }: Stack, scope: Scope): VcsRange | undefined {
  const [newest] = revisions;
  const oldest = revisions.at(-1);
  if (!newest || !oldest) return undefined;
  if (scope === "uncommitted") return newest.kind === "working" ? { from: newest.revision, to: newest.revision } : undefined;
  // Without a base the stack holds the whole history, which is no change of this branch.
  return base && oldest.kind === "commit" ? { from: oldest.revision, to: newest.revision } : undefined;
}

export type Compared = { readonly kind: Scope } | { readonly kind: "commit"; readonly id: string; readonly title: string };
export type FileChange =
  | { readonly kind: "changed"; readonly root: string; readonly file: ChangedFile; readonly patch: FilePatch; readonly compared: Compared }
  /** `cut`: more files changed than git's plugin lists. */
  | { readonly kind: "noRepository" | "unchanged" | "cut" };

/** How one file changed: in `commit`, else since the last commit, else on this branch. */
export async function readChange(review: Review, at: Location, path: string, commit: string | undefined, ctx: Context): Promise<FileChange> {
  const read = await review.stack({ at }, ctx);
  if (read.kind === "none") return { kind: "noRepository" };
  const { stack } = read;
  const tries: { range: VcsRange; compared: Compared }[] = [];
  if (commit === undefined) {
    for (const kind of SCOPES) {
      const range = rangeOf(stack, kind);
      if (range) tries.push({ range, compared: { kind } });
    }
  } else {
    // The stack only names what is newer than the base branch. Any other commit goes by its id.
    const title = stack.revisions.find(({ kind, revision }) => kind === "commit" && revision.startsWith(commit))?.title;
    tries.push({ range: { from: commit, to: commit }, compared: { kind: "commit", id: commit.slice(0, 7), title: title ?? "" } });
  }
  const paths = pathsIn(stack.root, at.folder, path);
  let isCut = false;
  for (const { range, compared } of tries) {
    const { file, cut } = await changedFile(review, at, range, paths, ctx);
    isCut ||= cut;
    if (file) return { kind: "changed", root: stack.root, file, compared, patch: await readPatch(review, at, range, file, ctx) };
  }
  return { kind: isCut ? "cut" : "unchanged" };
}

/** `full`: with every line of the file, not only those around a change. */
export const readPatch = (review: Review, at: Location, range: VcsRange, { path, previous }: ChangedFile, ctx: Context, full = false) =>
  review.patch({ at, range, path, ...(previous !== undefined && { previous }), ...(full && { full }) }, ctx);

/** What an agent's path can mean in the repository: it works in a folder of it, but git names files from the root. */
function pathsIn(root: string, folder: string, path: string): string[] {
  const full = resolvedPath(folder, path);
  const below = full === undefined ? undefined : pathBelow(root, full)?.join("/");
  return [...(below ? [below] : []), ...(isFullPath(path) ? [] : [path])];
}

type Listed = { readonly file?: ChangedFile | undefined; readonly cut: boolean };

/** The first of `paths` that changed. */
export async function changedFile(review: Review, at: Location, range: VcsRange, paths: readonly string[], ctx: Context): Promise<Listed> {
  const { files, cut } = await readFiles(review, at, range, paths, ctx);
  for (const path of paths) {
    // A new file can have the old name of a renamed one.
    const file = files.find((each) => each.path === path) ?? files.find((each) => each.previous === path);
    if (file) return { file, cut };
  }
  return { cut };
}

/** The changed files. Git's plugin sums up a large new folder: those that hold one of `paths` are listed too. */
export async function readFiles(review: Review, at: Location, range: VcsRange, paths: readonly string[], ctx: Context): Promise<ChangedFiles> {
  const { files, folders, cut } = await review.files({ at, range }, ctx);
  const isOpen = ({ path }: { readonly path: string }) => paths.some((each) => each === path || each.startsWith(`${path}/`));
  const inside = await Promise.all(folders.filter(isOpen).map(({ path }) => review.files({ at, range, folder: path }, ctx)));
  return {
    files: [...files, ...inside.flatMap((each) => each.files)],
    folders: folders.filter((each) => !isOpen(each)),
    cut: cut || inside.some((each) => each.cut),
  };
}
