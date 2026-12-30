// Which changed files to read first, from their paths alone, and the folders they are listed in.

/** In reading order. From `docs` on they are muted. */
const RANKS = ["source", "config", "docs", "test", "generated"] as const;
export type Rank = (typeof RANKS)[number];

const GENERATED =
  /(^|\/)(vendor|node_modules|dist|coverage|__snapshots__|(__)?generated(__)?)\/|(^|\/)(package-lock\.json|npm-shrinkwrap\.json|pnpm-lock\.yaml|bun\.lockb?|go\.sum|[^/]+\.lock)$|\.(min\.(js|css)|map|snap)$|[._](generated|gen|pb)\.|_pb2?\./i;
const TEST = /(^|\/)(tests?|__tests__|__mocks__|specs?|e2e|fixtures)\/|[._-](test|spec)\.\w+$|(^|\/)(test_[^/]+|conftest)\.py$/i;
const DOCS = /\.(mdx?|txt|rst)$|(^|\/)LICENSE$/i;
const CONFIG = /\.(jsonc?|ya?ml|toml|ini|cfg|properties|csproj)$|\.config\.\w+$|(^|\/)(\.[^/]+|Dockerfile|Makefile)$/i;

export function rankOf(path: string): Rank {
  if (GENERATED.test(path)) return "generated";
  if (TEST.test(path)) return "test";
  if (DOCS.test(path)) return "docs";
  return CONFIG.test(path) ? "config" : "source";
}

const placeOfRank = (path: string) => RANKS.indexOf(rankOf(path));

type Changed = { readonly path: string; readonly status: string; readonly additions: number; readonly deletions: number };
/** What an agent made of the files: all of them in reading order, and those that say nothing new. */
export type Order = { paths: string[]; muted: string[] };
export type Folder<F> = { readonly folder: string; readonly files: readonly F[] };

export const folderOf = (path: string) => path.slice(0, Math.max(path.lastIndexOf("/"), 0));
export const nameOf = (path: string) => path.slice(path.lastIndexOf("/") + 1);

/** Nothing is left to read of a deleted file. */
export const isMuted = ({ path, status }: Pick<Changed, "path" | "status">, order?: Order) =>
  status === "deleted" || rankOf(path) === "docs" || (order?.paths.includes(path) ? order.muted.includes(path) : placeOfRank(path) >= RANKS.indexOf("docs"));

const alphabetical = (a: Changed, b: Changed) => (a.path < b.path ? -1 : 1);
/** Within a rank, the largest change comes first. */
const importance = (a: Changed, b: Changed) =>
  Number(a.status === "deleted") - Number(b.status === "deleted") ||
  placeOfRank(a.path) - placeOfRank(b.path) ||
  b.additions + b.deletions - (a.additions + a.deletions) ||
  alphabetical(a, b);

const byFolder = <F extends Changed>(files: readonly F[]): Folder<F>[] =>
  [...Map.groupBy(files, ({ path }) => folderOf(path))].map(([folder, files]) => ({ folder, files }));

/** By folder. A folder stands where its most important file does. */
export const byImportance = <F extends Changed>(files: readonly F[]) => byFolder([...files].sort(importance));
export const byName = <F extends Changed>(files: readonly F[]) => byFolder([...files].sort(alphabetical));

/** Files that the order does not know come last. */
export function byOrder<F extends Changed>(files: readonly F[], { paths }: Order): F[] {
  const places = new Map(paths.map((path, index) => [path, index]));
  const positionOf = ({ path }: F) => places.get(path) ?? paths.length;
  return [...files].sort((a, b) => positionOf(a) - positionOf(b) || importance(a, b));
}
