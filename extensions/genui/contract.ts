import type { Schema } from "@earendil-works/pi-roam/v1";
import { BINDING, isBinding, propertiesOf, requiredOf } from "./schema.ts";

export { markColors, stepFields } from "./step.ts";

const DESCRIPTION_MAX = 160;

export type Component<P = unknown, V = unknown> = {
  /** Such as `Gauge`. */
  readonly name: string;
  /** Which question it answers. The agent chooses by this. */
  readonly description: string;
  /** The agent fills these in by order. Add new ones last, with `opt(...)`, or existing cards break. */
  readonly parameters: Schema<P>;
  /** What `loadViewData` returns to the renderer. The agent never sees it. */
  readonly viewData?: Schema<V>;
  /** The parameters that the view data depends on. It loads again only when one of these changes. Without it: when any does. */
  readonly loadsFrom?: readonly string[];
};

/** Defines a component. Register it in `worker.ts`, and its renderer in `web.tsx`. */
export function defineComponent<P, V = undefined>(component: Component<P, V>): Component<P, V> {
  const { name, description, parameters, loadsFrom = [] } = component;
  if (!/^[A-Z][A-Za-z0-9]*$/.test(name))
    throw new Error(`genui: "${name}" can't be a component's name. Start with a capital and use only letters and digits, such as "Gauge".`);
  if (!description.trim() || description.length > DESCRIPTION_MAX)
    throw new Error(`genui: ${name} needs a description of 1 to ${DESCRIPTION_MAX} characters: it is in the instructions of every chat.`);
  const fields = propertiesOf(parameters);
  if (!fields) throw new Error(`genui: the parameters of ${name} must be an obj({ ... }).`);
  const wrong = requiredOf(parameters).find((field) => isBinding(fields[field]));
  if (wrong) throw new Error(`genui: ${name} must do without ${wrong} until someone picks it: opt(binding(...)).`);
  const unknown = loadsFrom.find((field) => !fields[field]);
  if (unknown) throw new Error(`genui: loadsFrom of ${name} names ${unknown}, which is not one of its parameters.`);
  return component;
}

/**
 * A parameter that the component can also change, with `set`. The agent passes a `$variable`, which other components can
 * use too. Wrap it in `opt(...)`, because it is empty until someone picks something.
 */
export const binding = <S extends Schema>(schema: S): S => ({ ...schema, [BINDING]: true });
