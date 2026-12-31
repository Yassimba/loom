import { countChanges, plus } from "./changes.ts";
import { leaveOut, listed, notOwn } from "./files.ts";
import { type Answer, type Change, type Counts, countFiles, type Machine, notAtAll, plain, type Request, summarize, within } from "./tokei.ts";

export const TOOL = "count_lines";

export const INSTRUCTION = `Take every line count you state, even a rough one, from ${TOOL}, called again after files change.`;

export const DESCRIPTION = `Counts lines of code with tokei. The options combine; {} gives the size of the project.
\`total\` covers every file that git does not ignore; \`own\`, if there, is that without vendored, generated and lock files. Give \`own\` as the size of a project. \`languages\`, \`folders\` and \`largest\` cover \`own\`.
\`lines\` is \`code\` + \`comments\` + \`blanks\`. Markdown text counts as \`comments\`.
With \`since\`: lines \`added\` and \`removed\`, where an edited line is one of each, and the \`net\` growth.
Mention \`uncounted\`: files that tokei can't read, which are in no number.`;

export const PARAMETERS = {
  paths: "Files and folders, not patterns or `~`. A vendored folder or lock file that you name counts as `own`. Default: the working folder.",
  exclude: 'Patterns to leave out, as in .gitignore: ["*.test.ts", "vendor"].',
  since: 'Count the changes since this commit, tag or branch (from where the current branch left it), new files too. "HEAD": only uncommitted work.',
  detailed: "Add `folders`, one level deep, and the 10 `largest` files or changes.",
};

export async function countLines(request: Request, machine: Machine): Promise<Answer<Counts> | Answer<Change>> {
  const { exclude = [], detailed = false, since } = request;
  const paths = request.paths?.length ? request.paths : ["."];
  if (since !== undefined) return countChanges({ paths, exclude, detailed, since }, machine);
  const { run } = machine;
  // Include hidden files, such as a CI workflow. tokei skips them by default.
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
