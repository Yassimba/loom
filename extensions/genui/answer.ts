import type { StoredSlotValue } from "@earendil-works/pi-roam/v1/web";

export type CardState = { readonly [name: string]: StoredSlotValue };

const FIELDS = /\b(?:Input|TextArea|Select|RadioGroup|SegmentedControl|Checkbox|Slider|DatePicker)\(\s*(\$\w+)/g;
const MAX_ROWS = 100;

export function answerText(message: string, card: string, state: CardState, start: CardState): string {
  const fields = new Set([...card.matchAll(FIELDS)].map(([, name]) => name));
  const lines: string[] = [];
  for (const [name, held] of values(state)) {
    const value = unwrapped(held);
    const label = name.replace(/^\$/, "");
    const changed = JSON.stringify(value) !== JSON.stringify(unwrapped(start[name]));
    if (Array.isArray(value)) {
      if (changed) lines.push(`${label}:`, ...rows(value));
    } else if (plain(value) && (changed || fields.has(name))) lines.push(`${label}: ${value}`);
  }
  return lines.length ? `${message}\n\n${lines.join("\n")}` : message;
}

function* values(state: CardState): Generator<[string, unknown]> {
  for (const [name, value] of Object.entries(state)) {
    if (name.startsWith("$") || !isRecord(value) || "value" in value) yield [name, value];
    else yield* Object.entries(value);
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

const unwrapped = (held: unknown): unknown => (isRecord(held) && "value" in held && "componentType" in held ? held["value"] : held);

const plain = (value: unknown): value is string | number | boolean =>
  (typeof value === "string" && value.trim() !== "") || typeof value === "number" || typeof value === "boolean";

function rows(list: readonly unknown[]): string[] {
  const shown = list.slice(0, MAX_ROWS).map((row) => {
    if (!isRecord(row)) return `- ${String(row)}`;
    const cells = Object.entries(row).filter(([key, value]) => key !== "id" && plain(value));
    return `- ${cells.map(([key, value]) => `${key}: ${String(value)}`).join(", ")}`;
  });
  return shown.length ? shown : ["- none"];
}
