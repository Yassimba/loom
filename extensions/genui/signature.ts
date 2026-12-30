import type { Component } from "./contract.ts";
import { isBinding, type JsonSchema, propertiesOf, requiredOf } from "./schema.ts";

export function signatureOf({ name, parameters }: Component): string {
  const required = requiredOf(parameters);
  const fields = Object.entries(propertiesOf(parameters) ?? {});
  const list = fields.map(([field, schema]) => {
    if (isBinding(schema)) return `$${field}`;
    const optional = required.includes(field) ? "" : "?";
    const type = typeOf(schema);
    return type.startsWith("[") ? `[${field}]${optional}${type === "[]" ? "" : `:${type}`}` : `${field}${optional}${type && `:${type}`}`;
  });
  const notes = fields.flatMap(([field, { description }]) => (description ? [`${field}: ${description}`] : []));
  return `${name}(${list.join(", ")})${notes.length ? ` ${notes.join(". ")}` : ""}`;
}

function typeOf(schema: JsonSchema): string {
  const { type, anyOf, items, properties } = schema;
  if ("const" in schema) return JSON.stringify(schema.const);
  if (anyOf) return anyOf.map((option) => ("const" in option ? String(option.const) : typeOf(option) || "text")).join("|");
  if (items) return `[${typeOf(items)}]`;
  if (properties) {
    const fields = Object.entries(properties).map(([field, each]) => {
      const inner = typeOf(each);
      return `${field}${schema.required?.includes(field) ? "" : "?"}${inner && `: ${inner}`}`;
    });
    return `{${fields.join(", ")}}`;
  }
  return type === "string" ? "" : (type ?? "any");
}
