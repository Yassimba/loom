// Pi Roam's schemas are JSON Schema.
import type { Schema } from "@earendil-works/pi-roam/v1";

export type JsonSchema = {
  readonly type?: string;
  readonly properties?: Readonly<Record<string, JsonSchema>>;
  readonly required?: readonly string[];
  readonly items?: JsonSchema;
  readonly anyOf?: readonly JsonSchema[];
  readonly enum?: readonly unknown[];
  readonly const?: unknown;
  readonly description?: string;
};

export const BINDING = "x-genui-binding";
export const isBinding = (schema: unknown): boolean => (schema as Record<string, unknown> | undefined)?.[BINDING] === true;
export const propertiesOf = (schema: Schema): JsonSchema["properties"] => (schema as JsonSchema).properties;
export const bindingsOf = (schema: Schema): string[] => Object.entries(propertiesOf(schema) ?? {}).flatMap(([name, each]) => (isBinding(each) ? [name] : []));
/** Equal as long as `viewData` stays good. */
export const loadKey = (
  { name, loadsFrom }: { readonly name: string; readonly loadsFrom?: readonly string[] },
  parameters: Readonly<Record<string, unknown>>,
) => JSON.stringify([name, loadsFrom ? loadsFrom.map((field) => parameters[field] ?? null) : parameters]);
export const requiredOf = (schema: Schema): readonly string[] => (schema as JsonSchema).required ?? [];
