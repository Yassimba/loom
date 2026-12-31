import { checkValue, type Schema } from "@earendil-works/pi-roam/v1";
import type { Catalog } from "./catalog.ts";
import { propertiesOf, requiredOf } from "./schema.ts";

type Problem = ReturnType<Catalog["parse"]>["meta"]["errors"][number];
type Expression = { readonly k: string; readonly name?: string; readonly mappedProps?: Record<string, unknown> };
type Element = { readonly type: "element"; readonly typeName: string; readonly props: Record<string, unknown> };

const MAX = 8;
const SIZE_MAX = 20_000;
const DEPTH_MAX = 60;
const TOO_BIG = "Too big or too deep to draw. Show less, or let the user choose what to see";
const EDITS = new Set(["Append", "Prepend", "Remove", "RemoveAt", "Update", "Toggle"]);
const CAN_START_WITH = new Set(["StateRef", "Str", "Num", "Bool", "Null"]);
const ACTS = new Set(["Action", "Button", "IconButton", "Pressable"]);

export function checkCard(card: string, catalog: Catalog): string[] {
  let parsed: ReturnType<Catalog["parse"]>;
  try {
    parsed = catalog.parse(card);
  } catch (error) {
    // OpenUI's parser is recursive, so a deep card overflows the stack.
    if (error instanceof RangeError) return [TOO_BIG];
    throw error;
  }
  const { meta, root, rootExpression } = parsed;
  const problems = [...mistakes(card)];
  for (const error of meta.errors) if (!isIgnoredByOpenUi(error, catalog)) problems.push(textOf(error));
  if (meta.incomplete) problems.push("Cut off: a bracket or quote is open");
  for (const name of meta.unresolved) problems.push(`${name} is used but has no ${name} = line. A name from @Each works only inside that @Each`);
  if (!root && !rootExpression && !problems.length) problems.push("Nothing to show. First line: root = Col([...])");
  const elements = elementsIn(root ?? rootExpression);
  if (!elements) problems.push(TOO_BIG);
  for (const element of elements ?? []) problems.push(...lostInput(element, catalog), ...wrongParameters(element, catalog));
  return [...new Set(problems)].slice(0, MAX);
}

/** The written-out `path` of each Screenshot. One that comes from a list or a `$variable` is not here. */
export function screenshotsIn(card: string, catalog: Catalog): string[] {
  const { root, rootExpression } = catalog.parse(card);
  return (elementsIn(root ?? rootExpression) ?? []).flatMap(({ typeName, props }) =>
    typeName === "Screenshot" && typeof props.path === "string" ? [props.path] : [],
  );
}

function elementsIn(root: unknown): Element[] | undefined {
  const elements: Element[] = [];
  const open: [value: unknown, depth: number][] = [[root, 0]];
  let size = 0;
  for (let next = open.pop(); next; next = open.pop()) {
    const [value, depth] = next;
    if (typeof value !== "object" || value === null) continue;
    size += 1;
    // Each element adds about three levels here.
    if (size > SIZE_MAX || depth > DEPTH_MAX * 3) return undefined;
    if ((value as Element).type === "element") elements.push(value as Element);
    // What @Each and conditions draw is still an expression here.
    const { k, name, mappedProps } = value as Expression;
    if (k === "Comp" && name && mappedProps) elements.push({ type: "element", typeName: name, props: mappedProps });
    for (const inner of Object.values(value)) open.push([inner, depth + 1]);
  }
  return elements;
}

/** OpenUI shows such an input as filled in, but keeps the value to itself: no other part of the card sees it. */
function* lostInput({ typeName, props }: Element, { writtenBy }: Catalog): Generator<string> {
  for (const field of writtenBy(typeName)) {
    const kind = (props[field] as Expression | null | undefined)?.k;
    if (kind && !CAN_START_WITH.has(kind))
      yield `${typeName}: ${field} can't write to an expression such as x.field, only to a $variable. To tick rows, use Pressable([Row([Icon(@Includes($got, x.name) ? "square-check" : "square"), Text(x.name)], 2, "center")], @Set($got, @Toggle($got, x.name)), @Includes($got, x.name), 3) with $got = []`;
  }
}

function* wrongParameters({ typeName, props }: Element, { entries }: Catalog): Generator<string> {
  const component = entries.get(typeName)?.component;
  if (!component) return;
  for (const field of requiredOf(component.parameters)) if (props[field] === "") yield `${typeName}: ${field} is empty`;
  const fields = propertiesOf(component.parameters) ?? {};
  for (const [field, value] of Object.entries(props)) {
    const schema = fields[field];
    if (!schema || value === null || !isFixed(value)) continue;
    const wrong = checkValue(schema as Schema, value);
    if (wrong) yield `${typeName}: /${field}${wrong.replace(/^\/(?=:)/, "")}`;
  }
}

/** Whether a value is the same for as long as the card lives: it holds no expression. */
function isFixed(value: unknown): boolean {
  if (typeof value !== "object" || value === null) return true;
  return typeof (value as Expression).k !== "string" && Object.values(value).every(isFixed);
}

function isIgnoredByOpenUi({ code, component, path }: Problem, { entries, requiredOf }: Catalog): boolean {
  if (code === "excess-args") return true;
  return code === "type-mismatch" && !entries.has(component) && !requiredOf(component).includes(path.split("/")[1] ?? "");
}

function textOf({ message, statementId }: Problem): string {
  return statementId ? `${statementId}: ${message}` : message;
}

function* mistakes(card: string): Generator<string> {
  const code = card.replace(/"(?:\\.|[^"\\])*"/g, '""');
  if (/\+\s*\[|\]\s*\+/.test(code)) yield "+ joins text only and empties a list. Add with @Append(list, item), join with @Concat(a, b)";
  const open: string[] = [];
  for (const [token, name] of code.matchAll(/(@?[A-Za-z]\w*)\s*\(|[()]/g)) {
    if (token === ")") {
      open.pop();
      continue;
    }
    if (name === "Query" || name === "Mutation") yield `${name} gets nothing here. Put in what you know, or use a part that loads its own data`;
    if (name && EDITS.has(name.slice(1)) && name.startsWith("@")) {
      const around = open.findLast((outer) => outer !== "");
      if (around && ACTS.has(around)) yield `${name} alone changes nothing. Save it: @Set($items, ${name}($items, ...))`;
    }
    open.push(name ?? "");
  }
}
