import { countChanges, plus } from "./changes.ts";
import { leaveOut, listed, notOwn } from "./files.ts";
import { type Answer, type Change, type Counts, countFiles, type Machine, notAtAll, plain, type Request, summarize, within } from "./tokei.ts";

export const TOOL = "count_lines";

export const INSTRUCTION = `Take every line count you state, even a rough one, from ${TOOL}, called again after files change.`;

export const DESCRIPTION = `Counts lines of code with tokei. One call answers each of these, and you can combine the options:
- Project size: {}
- Largest folders and files: { "detailed": true }
- One folder, without its tests: { "paths": ["src"], "exclude": ["*.test.ts"] }
- Changes on this branch: { "since": "main" }
- Uncommitted changes: { "since": "HEAD" }

\`total\` covers every file that git does not ignore. If it includes vendored, generated or lock files, \`own\` is the count without them. Give \`own\` as the size of a project. \`languages\`, \`folders\` and \`largest\` cover \`own\`.
\`lines\` is \`code\` + \`comments\` + \`blanks\`. Markdown text counts as \`comments\`.
With \`since\`, you get the lines \`added\` and \`removed\`, and the \`net\` growth. An edited line counts as one added and one removed.
\`uncounted\` lists the files that tokei can't read, by kind. No number includes them, so mention them.`;

export const PARAMETERS = {
  paths: "Files and folders to count. Patterns and `~` do not work. A vendored folder or lock file that you name counts as `own`. Default: the working folder.",
  exclude: 'Patterns to leave out, as in .gitignore: ["*.test.ts", "vendor"].',
  since:
    "Count the changes since this commit, tag or branch, with uncommitted work and new files. For a branch, the count starts where the current branch left it.",
  detailed: "Add `folders`, one level deep, and `largest`, the 10 largest files or changes. To go deeper, name a folder in `paths`.",
};

export async function countLines(request: Request, machine: Machine): Promise<Answer<Counts> | Answer<Change>> {
  const { exclude = [], detailed = false, since } = request;
  const paths = request.paths?.length ? request.paths : ["."];
  if (since !== undefined) return countChanges({ paths, exclude, detailed, since }, machine);
  const { run } = machine;
  // As git does, and unlike tokei by itself: hidden files such as a CI workflow are part of a project.
  const files = await countFiles(run, paths, ["--hidden", "--exclude=.git", ...exclude.map((pattern) => `--exclude=${pattern}`)]);
  const other = new Set<string>();
  const uncounted = new Set<string>();
  for (const given of paths) {
    const path = plain(given) || ".";
    const full = (file: string) => (path === "." ? file : `${path}/${file}`);
    const here = files.flatMap(({ file }) => within(path, file) ?? []);
    if (here.includes("")) continue;
    for (const file of await notOwn(
      run,
      given,
      here.map((file) => ({ path: file, name: file })),
    ))
      other.add(full(file));
    const known = new Set(here);
    const missed = (await listed(run, given, leaveOut(exclude, path)))?.filter((file) => !known.has(file)) ?? [];
    for (const file of missed) uncounted.add(full(file));
    if (here.length === 0 && missed.length === 0) uncounted.add(path);
  }
  const named = new Set(paths.map(plain));
  const rows = files.map(({ language, file, counts }) => ({ language, file, own: named.has(file) || !other.has(file), row: counts }));
  return summarize(rows, { paths, zero: notAtAll, add: plus, size: ({ lines }) => lines, detailed, uncounted: [...uncounted] });
}
