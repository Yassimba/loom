// What Projections can draw of a repository, and one drawing of it as a page or as text.
import { createHash } from "node:crypto";
import type { Changes, Listed } from "../own.ts";
import { additions } from "./page.ts";
import type { Run } from "./program.ts";

/** On each machine, for all chats, so that a new chat can show a drawing at once. */
const STORE = 'store="$HOME/.local/share/loom/drawings"; mkdir -p "$store" || exit 1';
/** Pages of about 5 MB each. One that nobody looked at for longest is drawn again when someone does. */
const KEPT = 40;
const KEPT_HERE = 20;
const TEXT_MAX = 16_000;

export type What = { readonly id: string; readonly before?: string | undefined; readonly after?: string | undefined };
export type Printed = { readonly kind: "printed"; readonly text: string; readonly notes: string } | { readonly kind: "runsCode" };

type Defined = {
  id: string;
  title?: string;
  /** `default`: Projections shows it without a definition in the repository. */
  source?: string;
  requiresTrust?: boolean;
  rendererRequiresTrust?: boolean;
  definition?: { description?: string };
  description?: string;
  /** What must be installed or set up before it can be drawn. */
  needs?: { message?: string }[];
};
type Invalid = { id: string | null; path: string; diagnostics: { message: string }[] };

/** None outside a repository. With `old`, the list from the last time will do: then nobody looks whether files changed. */
export async function listDrawings(run: Run, program: string, old = false): Promise<{ drawings: Listed[]; isOld: boolean } | undefined> {
  const place = await locate(run, {}, !old).catch(() => undefined);
  if (!place) return undefined;
  const name = nameOf([program, place.where]);
  const [keptState, ...kept] = (await run(["sh", "-c", `${STORE}; cat "$store/$1.list"`, "sh", name])).stdout.split("\n");
  if (kept.length > 0 && (old || keptState === nameOf(place))) return { drawings: listedIn(kept.join("\n")), isOld: old };
  if (old) return listDrawings(run, program);
  const state = nameOf(place);
  const { stdout, stderr } = await run([program, "list", "--json"]);
  // One broken definition makes it fail, but it still lists all of them.
  if (!stdout.trim()) throw new Error(whyFailed(stderr));
  const drawings = listedIn(stdout);
  await run(["sh", "-c", `${STORE}; printf '%s\\n%s' "$2" "$3" >"$store/$1.list"`, "sh", name, state, stdout]);
  return { drawings, isOld: false };
}

function listedIn(json: string): Listed[] {
  const { projections = [], builtIns = [], invalid = [] } = JSON.parse(json) as { projections?: Defined[]; builtIns?: Defined[]; invalid?: Invalid[] };
  const known = new Set(projections.map(({ id }) => id));
  const isOwn = ({ source }: Defined) => source !== undefined && source !== "default";
  const listed = [...projections, ...builtIns.filter(({ id }) => !known.has(id))].map((each) => {
    const problem = each.needs?.map(({ message }) => message ?? "").join(" ");
    return {
      id: each.id,
      title: each.title ?? each.id,
      about: each.definition?.description ?? each.description ?? "",
      isOwn: isOwn(each),
      runsCode: (each.requiresTrust || each.rendererRequiresTrust) ?? false,
      ...(problem && { problem }),
    };
  });
  const broken = invalid.map(({ id, path, diagnostics }) => {
    const problem = `${path}: ${diagnostics.map(({ message }) => message).join(" ")}`;
    return { id: id ?? path, title: id ?? path, about: "", isOwn: true, runsCode: false, problem };
  });
  return [...listed.filter(({ isOwn }) => isOwn), ...listed.filter(({ isOwn }) => !isOwn), ...broken];
}

type Sides = { readonly from?: string; readonly to?: string };
/** `where` it is drawn, with the branch, and a `state` that is another text whenever the code to draw changes. */
type Place = Sides & { readonly where: string; readonly state: string };

/**
 * The commits to compare, from where the two split, as a pull request shows it. One command instead of a handful,
 * because starting one takes longer than what it does. Of the files, `state` holds those that git does not ignore.
 * Finding the state takes most of the time, so only `withState` does.
 */
async function locate(run: Run, { before = "", after = "" }: Omit<What, "id">, withState = true): Promise<Place> {
  const script = `
commit() { git rev-parse --verify --quiet --end-of-options "$1^{commit}" || { echo "There is no commit, tag or branch $1 here." >&2; exit 1; }; }
where=$(git rev-parse --show-prefix --show-toplevel) || exit 1
branch=$(git symbolic-ref --quiet HEAD)
to=; [ -z "$2" ] || to=$(commit "$2") || exit 1
from=; [ -z "$1" ] || from=$(commit "$1") || exit 1
[ -z "$from" ] || from=$(git merge-base "$from" "\${to:-HEAD}" || echo "$from")
[ -n "$to$3" ] || state=$(cd "$(git rev-parse --show-toplevel)" && { git rev-parse HEAD; git diff HEAD --binary; git ls-files -z --others --exclude-standard | xargs -0 git hash-object -- 2>/dev/null; git ls-files --others --exclude-standard; } | git hash-object --stdin)
printf '%s\\n' "$from" "$to" "$state" "$branch" "$where"`;
  const { code, stdout, stderr } = await run(["sh", "-c", script, "sh", before, after, withState ? "" : "without"]);
  if (code !== 0) throw new Error(stderr.trim().split("\n").at(-1));
  const [from, to, state = "", ...where] = stdout.split("\n");
  return { ...(from && { from }), ...(to && { to }), state, where: where.join("\n") };
}

const nameOf = (parts: unknown) => createHash("sha256").update(JSON.stringify(parts)).digest("hex").slice(0, 24);

function commandOf(program: string, id: string, { from, to }: Sides, mayRun: boolean): string[] {
  const what = from ? ["compare", to ? `${from}..${to}` : from] : ["show", ...(to ? [to] : [])];
  return [program, ...what, `--projection=${id}`, ...(mayRun ? ["--trust"] : [])];
}

async function print(run: Run, command: readonly string[], mayRun: boolean): Promise<Printed> {
  const { code, stdout, stderr } = await run(command);
  if (code === 0) return { kind: "printed", text: stdout, notes: stderr };
  if (!mayRun && /--trust\b/.test(stderr)) return { kind: "runsCode" };
  throw new Error(whyFailed(stderr));
}

/** The items of a drawing as text. It never runs code of the repository. */
export async function describeDrawing(run: Run, program: string, what: What): Promise<Printed> {
  const printed = await print(run, commandOf(program, what.id, await locate(run, what), false), false);
  if (printed.kind === "runsCode" || printed.text.length <= TEXT_MAX) return printed;
  return { ...printed, text: `${printed.text.slice(0, TEXT_MAX)}\n… cut off here: ${printed.text.length - TEXT_MAX} more characters.` };
}

/** `old`: the page from the last time will do. */
type Page = What & { readonly folder: string; readonly run: boolean; readonly again: boolean; readonly old: boolean };
/** `same` is equal for two pages that show the same. */
type Facts = { readonly same: string; readonly changes?: Changes; readonly ranCode?: true };
type DrawnPage = Omit<Facts, "ranCode"> & { readonly kind: "drawn"; readonly path: string; readonly isOld?: true };

type Side = { digest: string; provenance?: { definitionDigest?: string } };
type Document = Side & { before?: Side; after?: Side; comparator?: unknown; comparison?: { changes?: { status: string }[] }; notices?: string[] };

export function factsIn(json: string): Facts {
  const { before, after, comparator, comparison, ...alone } = JSON.parse(json) as Document;
  const what = [before, after, alone].map((side) => [side?.digest, side?.provenance?.definitionDigest]);
  const count = (status: string) => comparison?.changes?.filter((change) => change.status === status).length ?? 0;
  return {
    same: nameOf([additions(), what, comparator]),
    ...(comparison && { changes: { added: count("added"), removed: count("removed"), modified: count("modified") } }),
  };
}

type Kept = { readonly name: string; readonly last: string };
/** `name`: the page of exactly this code. `last` leads to the last page that was drawn here. */
const keptAs = (program: string, { id, after }: What, place: Place): Kept => ({
  name: nameOf([program, additions(), id, place]),
  last: nameOf([program, additions(), id, place.where, place.from, after]),
});

/** Draws it as a page for all chats, unless there is one of the same code. */
export async function drawPage(run: Run, program: string, page: Page): Promise<DrawnPage | { kind: "runsCode" }> {
  if (page.old && !page.again) {
    const { last } = keptAs(program, page, await locate(run, page, false));
    const known = await give(run, page.folder, last, true);
    if (known) return known;
  }
  const place = await locate(run, page);
  const { name } = keptAs(program, page, place);
  const known = page.again ? undefined : await give(run, page.folder, name);
  if (known) return known;
  const asked = make(run, program, page, place);
  awaited.add(asked);
  const made = await asked.finally(() => awaited.delete(asked));
  if (made.kind === "runsCode") return { kind: "runsCode" };
  const drawn = await give(run, page.folder, name);
  if (!drawn) throw new Error("The drawing could not be kept.");
  return drawn;
}

/** Links a kept page in `folder`, where the people of this chat may read it. */
async function give(run: Run, folder: string, name: string, isLast = false): Promise<DrawnPage | undefined> {
  const script = `${STORE}; cd "$store" && mkdir -p "$1" || exit 1
name=$2; [ -z "$3" ] || name=$(cat "$2.last" 2>/dev/null) || exit 0
[ -f "$name.html" ] || exit 0
ln -f "$name.html" "$1/$name.html" 2>/dev/null || cp "$name.html" "$1/$name.html" || exit 1
touch "$name.html" "$1/$name.html"
(cd "$1" && ls -t *.html | tail -n +${KEPT_HERE + 1} | xargs rm -f)
printf '%s\\n' "$name"; cat "$name.facts"`;
  const { stdout } = await run(["sh", "-c", script, "sh", folder, name, isLast ? "last" : ""]);
  const [given, facts] = stdout.split("\n");
  if (!given || !facts) return undefined;
  const { ranCode, ...rest } = JSON.parse(facts) as Facts;
  // If the code changed, someone has to press Run again, so the old one would only flash by.
  if (isLast && ranCode) return undefined;
  return { kind: "drawn", path: `${folder}/${given}.html`, ...rest, ...(isLast && { isOld: true }) };
}

/** Whoever asks for a page that is being drawn, also to be ready for later, waits for that one. */
const making = new Map<string, ReturnType<typeof draw>>();
/** Those that someone looks at an empty card for. */
const awaited = new Set<ReturnType<typeof draw>>();

function make(run: Run, program: string, what: Pick<Page, "id" | "after" | "run">, place: Place): ReturnType<typeof draw> {
  const kept = keptAs(program, what, place);
  const key = JSON.stringify([kept.name, what.run]);
  const known = making.get(key);
  if (known) return known;
  const started = draw(run, program, what, place, kept).finally(() => making.delete(key));
  making.set(key, started);
  return started;
}

async function draw(run: Run, program: string, what: Pick<Page, "id" | "run">, place: Place, { name, last }: Kept): Promise<{ kind: "made" | "runsCode" }> {
  const { stdout: store } = await run(["sh", "-c", `${STORE}; printf %s "$store"`]);
  // Projections never writes over a file, and a page that is half there must not be shown.
  const next = `${store}/${crypto.randomUUID()}.part`;
  const printed = await print(run, [...commandOf(program, what.id, place, what.run), "--json", `--html=${next}`], what.run);
  if (printed.kind === "runsCode") return printed;
  const facts: Facts = { ...factsIn(printed.text), ...(what.run && { ranCode: true }) };
  // The page before this one goes: chats that show it have a link of their own.
  const keep = `${STORE}; cd "$store" || exit 1
printf %s "$5" >>"$1" && printf %s "$4" >"$2.facts" && mv -f "$1" "$2.html" || exit 1
old=$(cat "$3.last" 2>/dev/null); printf %s "$2" >"$3.last" || exit 1
[ -z "$old" ] || [ "$old" = "$2" ] || rm -f "$old.html" "$old.facts"
ls -t *.html | tail -n +${KEPT + 1} | while read -r old; do rm -f "$old" "\${old%.html}.facts"; done
find . -maxdepth 1 -type f -mtime +30 -exec rm -f {} +`;
  const kept = await run(["sh", "-c", keep, "sh", next, name, last, JSON.stringify(facts), additions(notesIn(printed))]);
  if (kept.code !== 0) throw new Error(kept.stderr.trim() || "The drawing could not be kept.");
  return { kind: "made" };
}

/** Comparisons that are drawn at the same time while nobody waits for them. */
const AHEAD_AT_ONCE = 3;
const AHEAD_MAX = 12;

/** Draws what people look at first, so that it opens at once: what the branch changes, or the code as it is. It runs no code of the repository. */
export async function drawAhead(run: Run, program: string): Promise<void> {
  const list = await listDrawings(run, program);
  const drawings = list?.drawings.filter(({ runsCode, problem }) => !runsCode && !problem).slice(0, AHEAD_MAX) ?? [];
  if (drawings.length === 0) return;
  const script = `
base=$(git symbolic-ref --quiet --short refs/remotes/origin/HEAD)
for each in \${base:-origin/main origin/master} main master; do git rev-parse --verify --quiet "$each^{commit}" >/dev/null && git merge-base "$each" HEAD; done
[ -n "$(git status --porcelain)" ] || { echo clean; git rev-parse HEAD; }`;
  const [bases = "", head] = (await run(["sh", "-c", script])).stdout.split("clean\n").map((part) => part.trim());
  // Agents say main, and Pi's branch view says origin/main. Without any change there is nothing to compare.
  const froms = [...new Set(bases.split("\n").filter((from) => from && from !== head))];
  const wanted = (froms.length > 0 ? froms : [undefined]).flatMap((before) => drawings.map(({ id }) => ({ id, before })));
  const places = new Map<string | undefined, Place>();
  for (const before of new Set(wanted.map((each) => each.before))) places.set(before, await locate(run, { before }));
  const next = async (): Promise<void> => {
    for (let what = wanted.shift(); what; what = wanted.shift()) {
      while (awaited.size > 0) await Promise.allSettled(awaited);
      const place = places.get(what.before) as Place;
      const { name } = keptAs(program, what, place);
      const known = await run(["sh", "-c", `${STORE}; [ -f "$store/$1.html" ]`, "sh", name]);
      // One that can't be drawn says why once someone opens it.
      if (known.code !== 0) await make(run, program, { ...what, run: false }, place).catch(() => undefined);
    }
  };
  await Promise.all(Array.from({ length: AHEAD_AT_ONCE }, next));
}

/** What Projections says about a page, on its two ways out. */
const notesIn = ({ text, notes }: { readonly text: string; readonly notes: string }) => [
  ...((JSON.parse(text) as Document).notices ?? []),
  ...notes.split("\n").flatMap((line) => /^projections: note: (.*)/.exec(line)?.[1] ?? []),
];

/** The sentence of Projections that says what is wrong. */
export function whyFailed(stderr: string): string {
  const lines = stderr.split("\n").filter((line) => line.trim() && !/^projections: warning:/.test(line));
  const first = lines.find((line) => line.startsWith("projections: ")) ?? lines.at(-1);
  return first?.replace(/^projections: /, "").slice(0, 500) ?? "Projections stopped without saying why.";
}
