import type { ComposeContext, RegistryTable } from "@earendil-works/pi-roam/v1";
import type { Entry, Extension } from "./contract.worker.ts";
import { isInput, isPart } from "./guide.ts";
import { bindingsOf, type JsonSchema } from "./schema.ts";
import { createParser } from "./vendor/parser.js";
import openui from "./vendor/schema.json" with { type: "json" };

const OWN = openui.schema.$defs as unknown as Readonly<Record<string, JsonSchema>>;

export type Catalog = {
  readonly entries: ReadonlyMap<string, Entry>;
  readonly instructions: string;
  readonly parse: ReturnType<typeof createParser>["parse"];
  readonly requiredOf: (component: string) => readonly string[];
  /** The parameters that a component writes to, so they need a `$variable`. */
  readonly writtenBy: (component: string) => readonly string[];
};

export function catalogOf(table: RegistryTable<Extension>, report: ComposeContext["report"]): Catalog {
  const entries = new Map<string, Entry>();
  const sections: string[] = [];
  for (const { plugin, value } of table) {
    const mine = value.components.filter(({ component: { name } }) => {
      const owner = entries.get(name)?.from.plugin ?? (isTaken(name) ? "GenUI itself" : undefined);
      if (owner) report({ message: `component_exists: ${name} is already registered by ${owner}. Choose another name.`, plugins: [plugin] });
      return !owner;
    });
    for (const registered of mine) entries.set(registered.component.name, { ...registered, from: { plugin, title: value.title } });
    if (mine.length === 0) continue;
    sections.push(
      [
        `Parts from ${value.title}.${value.guidance ? ` ${value.guidance}` : ""}`,
        ...mine.map(({ component: { name, description } }) => `- ${name}: ${description}`),
      ].join("\n"),
    );
  }
  const theirs = Object.fromEntries([...entries.values()].map(({ component: { name, parameters } }) => [name, readable(parameters as JsonSchema)]));
  const defs = { ...OWN, ...theirs };
  const parser = createParser(
    {
      ...openui.schema,
      properties: { ...openui.schema.properties, ...Object.fromEntries(Object.keys(theirs).map((name) => [name, { $ref: `#/$defs/${name}` }])) },
      $defs: defs,
    },
    openui.root,
  );
  return {
    entries,
    instructions: sections.join("\n"),
    parse: (card) => parser.parse(card),
    requiredOf: (component) => defs[component]?.required ?? [],
    writtenBy: (component) => {
      const entry = entries.get(component);
      if (entry) return bindingsOf(entry.component.parameters);
      return isInput(component) ? Object.keys(OWN[component]?.properties ?? {}).slice(0, 1) : [];
    },
  };
}

function isTaken(name: string): boolean {
  // Ours in charts.ts replaces it. Cards from before keep OpenUI's.
  if (name === "Chart") return false;
  if (isPart(name) || Object.hasOwn(OWN, name)) return true;
  const alone = createParser(
    { ...openui.schema, properties: { [name]: { $ref: `#/$defs/${name}` } }, $defs: { [name]: { type: "object", properties: {} } } },
    name,
  );
  return (alone.parse(`root = ${name}()`).root as { typeName?: string } | null)?.typeName !== name;
}

/** Converts Pi Roam's `oneOf`, a union of constants, to an `enum`, because OpenUI's parser only checks those. */
function readable(schema: JsonSchema): JsonSchema {
  const { anyOf, items, properties } = schema;
  if (anyOf?.every((option) => "const" in option)) return { ...(anyOf[0] && { type: anyOf[0].type }), enum: anyOf.map((option) => option.const) };
  return {
    ...schema,
    ...(anyOf && { anyOf: anyOf.map(readable) }),
    ...(items && { items: readable(items) }),
    ...(properties && { properties: Object.fromEntries(Object.entries(properties).map(([name, each]) => [name, readable(each)])) }),
  };
}
