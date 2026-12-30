import { output, type Run } from "./tokei.ts";

/** Windows takes a command of at most 32,767 characters. */
const COMMAND_MAX = 20_000;

export function batches(files: string[], room: number): string[][] {
  const all: string[][] = [];
  let left = 0;
  for (const file of files) {
    const size = file.length + room;
    if (left < size) {
      all.push([]);
      left = COMMAND_MAX;
    }
    all.at(-1)?.push(file);
    left -= size;
  }
  return all;
}

/** Patterns of .gitignore, written from the working folder, as git leaves them out from `folder`. Without a slash inside, one matches in every folder. */
export function leaveOut(patterns: readonly string[], folder = "."): string[] {
  return patterns.flatMap((pattern) => {
    const path = pattern.replace(/\/$/, "");
    const anchored = path.replace(/^\//, "");
    const glob = path.includes("/") ? (anchored.startsWith(`${folder}/`) ? anchored.slice(folder.length + 1) : anchored) : `**/${path}`;
    return [`:(exclude,glob)${glob}`, `:(exclude,glob)${glob}/**`];
  });
}

const paths = (printed: string) => printed.split("\0").filter(Boolean);

/** The files in `folder` that git does not ignore, from `folder`; undefined where git can't tell. */
export async function listed(run: Run, folder: string, exclude: readonly string[]): Promise<string[] | undefined> {
  const list = async (...options: string[]) => paths(await output(run, ["git", "-C", folder, "ls-files", "-z", ...options, "--", ".", ...exclude]));
  try {
    const [tracked, untracked, deleted] = [await list("--stage"), await list("--others", "--exclude-standard"), new Set(await list("--deleted"))];
    // `<mode> <hash> <stage>\t<path>`: a link or a repository inside this one is no file of its own.
    const files = tracked.flatMap((line) => (line.startsWith("100") ? [line.slice(line.indexOf("\t") + 1)] : []));
    return [...new Set([...files.filter((file) => !deleted.has(file)), ...untracked.filter((file) => !file.endsWith("/"))])];
  } catch {
    return undefined;
  }
}

const VENDORED = /(^|\/)(vendor|vendored|third[_-]party|node_modules|bower_components|Pods|dist)\//;
const GENERATED =
  /(^|\/)(go\.sum|npm-shrinkwrap\.json)$|[-.]lock(b|file)?(\.(json|ya?ml|hcl))?$|\.min\.(js|css)$|\.map$|_pb2(_grpc)?\.pyi?$|\.pb\.go$|\.g\.dart$|\.generated\.\w+$/;

/**
 * Which files nobody here wrote: vendored, generated and lock files, by their name or by GitHub's marks in .gitattributes.
 * `path` is from `folder`; `name` is what to judge it by, without the folder the caller asked for.
 */
export async function notOwn(run: Run, folder: string, files: { path: string; name: string }[]): Promise<Set<string>> {
  const found = new Set(files.flatMap(({ path, name }) => (VENDORED.test(name) || GENERATED.test(name) ? [path] : [])));
  const git = (...args: string[]) => output(run, ["git", "-C", folder, ...args]);
  const marked = await git("grep", "--untracked", "-l", "-e", "linguist-", "--", ":(top,glob)**/.gitattributes").catch(() => "");
  if (!marked) return found;
  const marks = ["linguist-vendored", "linguist-generated"];
  for (const batch of batches(
    files.map(({ path }) => path),
    3,
  )) {
    // For each file and mark: the path, the mark, its value.
    const said = (await git("check-attr", "-z", ...marks, "--", ...batch)).split("\0");
    for (let at = 0; at + 5 < said.length; at += 6) {
      const path = said[at] ?? "";
      const values = [said[at + 2], said[at + 5]];
      if (values.some((value) => value === "set" || value === "true")) found.add(path);
      else if (values.some((value) => value === "unset" || value === "false")) found.delete(path);
    }
  }
  return found;
}
