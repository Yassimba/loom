export type Request = { paths?: readonly string[]; exclude?: readonly string[]; since?: string; detailed?: boolean };
export type Counts = { lines: number; code: number; comments: number; blanks: number };
export type Change = { added: number; removed: number; net: Counts };
type Sum<Row> = { files: number } & Row;
/** What was counted: `Row` says it in the same way everywhere. */
export type Answer<Row> = {
  since?: string;
  /** Which question this answers: an agent asks several at once, and can mix up their answers. */
  paths: readonly string[];
  total: Sum<Row>;
  /** The two parts of `total`, when there is a second. */
  own?: Sum<Row>;
  vendored_or_generated?: Sum<Row>;
  languages: ({ language: string } & Sum<Row>)[];
  folders?: ({ folder: string } & Sum<Row>)[];
  largest?: ({ file: string } & Row)[];
  uncounted?: { files: number; kinds: { kind: string; files: number }[] };
};

/** Runs a program with its arguments as they are, without a shell: shells quote differently on Windows. */
export type Run = (command: string[]) => Promise<{ code: number; stdout: string; stderr: string }>;
/**
 * The computer that has the files, which is not always the one this runs on. `remove` tries again when a folder is in use:
 * programs that follow git, such as git-ai, write into a new clone. It does not fail, as the count is there by then.
 */
export type Machine = { run: Run; tempDir(): Promise<string>; remove(folder: string): Promise<void> };

type Stats = { code: number; comments: number; blanks: number; blobs?: Record<string, Stats> };
type Tokei = Record<string, { reports: { name: string; stats: Stats }[] }>;

const INSTALL = {
  tokei:
    "Give no line count. Offer the person to install it: macOS `brew install tokei`; Windows `winget install XAMPPRocky.tokei` or `scoop install tokei`; " +
    "Linux `pacman -S tokei`, `dnf install tokei`, `apk add tokei` or `zypper install tokei`; anywhere with Rust `cargo install tokei`. Pi may need a restart to find it.",
  git: "Leave out `since` to count what is there now, or offer the person to install git.",
};
const KINDS_MAX = 8;
const FOLDERS_MAX = 30;
const LARGEST_MAX = 10;

export const notAtAll: Counts = { lines: 0, code: 0, comments: 0, blanks: 0 };

/** An error an agent can act on: a code that stays the same, what went wrong, and what to do now. */
export const failure = (code: string, cause: string, next: string) => new Error(`${code}: ${cause} ${next}`);

/** What a program printed. Fails with what it said. */
export async function output(run: Run, command: string[]): Promise<string> {
  // A program that can't start is an error in Pi Roam, and a failed run with the same words in Pi.
  const { code, stdout, stderr } = await run(command).catch((error: Error) => ({ code: 1, stdout: "", stderr: error.message }));
  if (code === 0) return stdout;
  const program = command[0] as keyof typeof INSTALL;
  if (/ENOENT|not found in \$PATH/.test(stderr)) throw failure(`${program}_missing`, `This machine has no ${program} on its PATH.`, INSTALL[program]);
  throw new Error(stderr.trim() || `${program} stopped with code ${code}`);
}

/** `file` as seen from `path`, `""` for the path itself; undefined when it is not in there. */
export function within(path: string, file: string): string | undefined {
  if (path === "" || path === ".") return file;
  if (file === path) return "";
  return file.startsWith(`${path}/`) ? file.slice(path.length + 1) : undefined;
}

/** A path as answers have it: with `/`, also on Windows, and without `./` or a `/` at its end. */
export const plain = (path: string) =>
  path
    .replaceAll("\\", "/")
    .replace(/^(\.\/+)+/, "")
    .replace(/\/+$/, "");

/** A file's counts with those of the languages embedded in it, which tokei keeps apart. */
function whole({ code, comments, blanks, blobs = {} }: Stats): Counts {
  const counts = { lines: code + comments + blanks, code, comments, blanks };
  for (const embedded of Object.values(blobs).map(whole)) for (const key of Object.keys(counts) as (keyof Counts)[]) counts[key] += embedded[key];
  return counts;
}

export async function countFiles(run: Run, paths: readonly string[], options: readonly string[] = []) {
  const printed = await output(run, ["tokei", "--output=json", ...options, "--", ...paths]).catch((error: Error) => {
    const missing = error.message.match(/^Error: '(.*)' not found\.?$/s)?.[1];
    throw missing === undefined ? error : notFound(missing);
  });
  const { Total: _, ...found } = JSON.parse(printed) as Tokei;
  const files = Object.entries(found).flatMap(([language, { reports }]) =>
    reports.map(({ name, stats }) => ({ language, file: plain(name), counts: whole(stats) })),
  );
  // tokei counts a file again for each path that holds it.
  return [...new Map(files.map((counted) => [counted.file, counted])).values()];
}

export const notFound = (path: string) =>
  failure(
    "path_not_found",
    `There is no file or folder "${path}".`,
    "List its folder to check the name. A path is absolute or from the working folder; `~` and patterns such as `*.ts` do not work here.",
  );

export type Counted<Row> = { language: string; file: string; own: boolean; row: Row };

/** The folder that holds all files, with a `/` at its end; empty when there is none. */
function sharedFolder(files: string[]): string {
  let shared = files[0]?.replace(/[^/]*$/, "") ?? "";
  for (const file of files) while (!file.startsWith(shared)) shared = shared.replace(/[^/]*\/$/, "");
  return shared;
}

/** Files by extension, or by their whole name without one, such as LICENSE: most first. */
function kinds(files: string[]) {
  const all = Object.entries(Object.groupBy(files, (file) => file.match(/[^/](\.[^./]+)$/)?.[1]?.toLowerCase() ?? file.replace(/^.*\//, "")))
    .map(([kind, some = []]) => ({ kind, files: some.length }))
    .toSorted((a, b) => b.files - a.files || a.kind.localeCompare(b.kind));
  const rest = all.splice(KINDS_MAX).reduce((sum, { files }) => sum + files, 0);
  return rest > 0 ? [...all, { kind: "(other kinds)", files: rest }] : all;
}

export function summarize<Row extends object>(
  files: Counted<Row>[],
  of: { paths: readonly string[]; zero: Row; add: (a: Row, b: Row) => Row; size: (row: Row) => number; detailed: boolean; uncounted: string[] },
): Answer<Row> {
  const sum = (some: { row: Row }[]) => ({ files: some.length, ...some.reduce((total, { row }) => of.add(total, row), of.zero) });
  const groups = (by: (file: Counted<Row>) => string) =>
    Object.entries(Object.groupBy(own, by))
      .map(([name, some = []]) => ({ name, some, size: of.size(sum(some)) }))
      .toSorted((a, b) => b.size - a.size || a.name.localeCompare(b.name));
  const own = files.filter((file) => file.own);
  const other = files.filter((file) => !file.own);

  const folders = () => {
    const shared = sharedFolder(own.map(({ file }) => file));
    const all = groups(({ file }) => {
      const end = file.indexOf("/", shared.length);
      return end === -1 ? `${shared || "./"} (files directly in it)` : file.slice(0, end);
    });
    const rest = all.slice(FOLDERS_MAX);
    if (rest.length > 0) all.splice(FOLDERS_MAX, rest.length, { name: `(${rest.length} smaller folders)`, some: rest.flatMap(({ some }) => some), size: 0 });
    return all.map(({ name, some }) => ({ folder: name, ...sum(some) }));
  };
  const largest = () =>
    own
      .toSorted((a, b) => of.size(b.row) - of.size(a.row) || a.file.localeCompare(b.file))
      .slice(0, LARGEST_MAX)
      .map(({ file, row }) => ({ file, ...row }));
  return {
    paths: of.paths,
    total: sum(files),
    ...(other.length > 0 && { own: sum(own), vendored_or_generated: sum(other) }),
    languages: groups(({ language }) => language).map(({ name, some }) => ({ language: name, ...sum(some) })),
    ...(of.detailed && { folders: folders(), largest: largest() }),
    ...(of.uncounted.length > 0 && { uncounted: { files: of.uncounted.length, kinds: kinds(of.uncounted) } }),
  };
}
