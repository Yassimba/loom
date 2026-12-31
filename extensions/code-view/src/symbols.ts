// Which functions, classes and types a change touched, for JavaScript and TypeScript.
import { parser } from "@lezer/javascript";
import { type Code, countsOf, foldUnchanged, type Row } from "./rows.ts";

export type SymbolKind = "function" | "class" | "type" | "value";
type Lines = { readonly from: number; readonly to: number };
/** `parameters`: as the code writes them, in brackets. */
type Found = Lines & {
  readonly name: string;
  readonly kind: SymbolKind;
  readonly parameters: string;
  readonly text: string;
  readonly members: readonly Found[];
};

export type SymbolChange = {
  /** Unlike any other in its file. */
  readonly id: string;
  readonly name: string;
  readonly parameters: string;
  /** `rest`: every changed line that is in none of the others, such as an import. */
  readonly kind: SymbolKind | "rest";
  readonly change: "added" | "changed" | "removed";
  readonly rows: readonly Row[];
  readonly additions: number;
  readonly deletions: number;
};

type Node = ReturnType<typeof parser.parse>["topNode"];

const DIALECTS: Readonly<Record<string, string>> = {
  js: "jsx",
  jsx: "jsx",
  mjs: "jsx",
  cjs: "jsx",
  ts: "ts",
  mts: "ts",
  cts: "ts",
  tsx: "ts jsx",
};
const dialectOf = (path: string) => {
  const extension = path.slice(path.lastIndexOf(".") + 1).toLowerCase();
  return Object.hasOwn(DIALECTS, extension) ? DIALECTS[extension] : undefined;
};
export const hasSymbols = (path: string) => dialectOf(path) !== undefined;

const KINDS: Readonly<Record<string, SymbolKind>> = {
  FunctionDeclaration: "function",
  AmbientFunctionDeclaration: "function",
  ClassDeclaration: "class",
  InterfaceDeclaration: "type",
  TypeAliasDeclaration: "type",
  EnumDeclaration: "type",
  NamespaceDeclaration: "value",
  VariableDeclaration: "value",
  MethodDeclaration: "function",
  PropertyDeclaration: "value",
};
const FUNCTIONS = ["ArrowFunction", "FunctionExpression"];
const NAMES = ["VariableDefinition", "TypeDefinition", "PropertyDefinition", "PrivatePropertyDefinition"];

/** The symbols of a file, in its order. */
function symbolsOf(text: string, dialect: string): readonly Found[] {
  const starts = [0, ...[...text.matchAll(/\n/g)].map(({ index }) => index + 1)];
  const lineAt = (at: number) => {
    let [low, high] = [0, starts.length];
    while (high - low > 1) {
      const middle = (low + high) >> 1;
      if ((starts[middle] ?? 0) <= at) low = middle;
      else high = middle;
    }
    return low + 1;
  };
  const read = (outer: Node, prefix: string): Found | undefined => {
    const node = [outer, ...childrenOf(outer)].find(({ name }) => name in KINDS);
    const kind = node && KINDS[node.name];
    if (!node || !kind) return undefined;
    const parts = childrenOf(node);
    const named = parts.find(({ name }) => NAMES.includes(name));
    const own = parts.find(({ name }) => FUNCTIONS.includes(name));
    const parameters = [...parts, ...(own ? childrenOf(own) : [])].find(({ name }) => name === "ParamList");
    // A comment right above belongs to it.
    let first = outer;
    for (let above = outer.prevSibling; above?.name.endsWith("Comment") && lineAt(above.to) >= lineAt(first.from) - 1; above = above.prevSibling) first = above;
    const name = prefix + (named ? text.slice(named.from, named.to) : "default");
    const body = parts.find((part) => part.name === "ClassBody");
    return {
      name,
      kind: own ? "function" : kind,
      parameters: parameters ? text.slice(parameters.from, parameters.to).replaceAll(/\s+/g, " ") : "",
      from: lineAt(first.from),
      to: lineAt(outer.to),
      text: text.slice(first.from, outer.to),
      members: body ? childrenOf(body).flatMap((member) => read(member, `${name}.`) ?? []) : [],
    };
  };
  return childrenOf(parser.configure({ dialect }).parse(text).topNode).flatMap((node) => read(node, "") ?? []);
}

function childrenOf(node: Node): Node[] {
  const children: Node[] = [];
  for (let child = node.firstChild; child; child = child.nextSibling) children.push(child);
  return children;
}

/** By name. Overloads share one, so each gets its number. */
function byId(symbols: readonly Found[]): Map<string, Found> {
  const seen = new Map<string, number>();
  return new Map(
    symbols.map((symbol) => {
      const count = (seen.get(symbol.name) ?? 0) + 1;
      seen.set(symbol.name, count);
      return [count === 1 ? symbol.name : `${symbol.name} ${count}`, symbol];
    }),
  );
}

type Pair = { readonly id: string; readonly before: Found | undefined; readonly after: Found | undefined };

function pairsOf(before: readonly Found[], after: readonly Found[]): Pair[] {
  const [old, now] = [byId(before), byId(after)];
  const ids = [...now.keys(), ...[...old.keys()].filter((id) => !now.has(id))];
  return ids.flatMap((id): Pair[] => {
    const pair = { id, before: old.get(id), after: now.get(id) };
    if (pair.before?.text === pair.after?.text) return [];
    // Of a class that was there before, only what changed in it. The class itself stands for the rest of it.
    const members = pair.before && pair.after ? pairsOf(pair.before.members, pair.after.members) : [];
    return [...members, pair];
  });
}

/** What changed in the whole file `code`, symbol by symbol. None when its language is not known. */
export function changedSymbols(path: string, code: Code): readonly SymbolChange[] {
  const dialect = dialectOf(path);
  if (dialect === undefined) return [];
  const pairs = pairsOf(symbolsOf(code.old, dialect), symbolsOf(code.new, dialect));
  const REST = " rest";
  const owned = new Map<string, { readonly rows: Row[]; last?: number }>([...pairs.map(({ id }) => id), REST].map((id) => [id, { rows: [] }]));
  for (const [index, row] of code.rows.entries()) {
    // Members come before their class, so a line goes to the smallest symbol that holds it.
    const owner = row.kind === "line" && pairs.find(({ before, after }) => holds(after, row.new) || (row.new === undefined && holds(before, row.old)));
    const own = owned.get(owner ? owner.id : REST);
    // Lines of another symbol stood in between.
    if (own?.last !== undefined && own.last < index - 1) own.rows.push({ kind: "gap", section: "", text: "" });
    own?.rows.push(row);
    if (own) own.last = index;
  }
  const changes = pairs.map(({ id, before, after }) => ({
    id,
    name: (after ?? before)?.name ?? id,
    parameters: (after ?? before)?.parameters ?? "",
    kind: (after ?? before)?.kind ?? ("value" as const),
    change: !before ? ("added" as const) : after ? ("changed" as const) : ("removed" as const),
    rows: owned.get(id)?.rows ?? [],
  }));
  return [...changes, { id: REST, name: "", parameters: "", kind: "rest" as const, change: "changed" as const, rows: owned.get(REST)?.rows ?? [] }]
    .map((each) => ({ ...each, ...countsOf(each.rows), rows: foldUnchanged(each.rows) }))
    .filter(({ additions, deletions }) => additions + deletions > 0);
}

const holds = (symbol: Lines | undefined, line: number | undefined) => symbol !== undefined && line !== undefined && line >= symbol.from && line <= symbol.to;
