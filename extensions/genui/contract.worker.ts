import { type Ctx, defineFacet, type Facet, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import type { Component } from "./contract.ts";
import { genui } from "./plugin.ts";

/** Loads the data for a renderer when a card shows and when its parameters change. Runs with the rights of the session's agents. */
export type LoadViewData<P, V> = (parameters: P, ctx: Ctx<PiRoamPrincipal>) => V | Promise<V>;

export type Registered = { readonly component: Component; readonly loadViewData?: LoadViewData<unknown, unknown> };
export type Entry = Registered & { readonly from: { readonly plugin: string; readonly title: string } };
export type Extension = {
  /** The plugin's name, such as "Power grid". The agent sees it, and so does a person when the plugin is off. */
  readonly title: string;
  /** One or two sentences: when to use the components, and where their parameters come from. */
  readonly guidance?: string;
  readonly components: readonly Registered[];
};

export const Extensions = genui.registry<Extension, { readonly instructions: string; readonly entries: ReadonlyMap<string, Entry> }>("extensions", {
  version: 1,
});

export type GenuiWorker = {
  registerComponent<P>(component: Component<P, undefined>): void;
  registerComponent<P, V>(component: Component<P, V>, options: { readonly loadViewData: LoadViewData<P, V> }): void;
};

/** The default export of `worker.ts`. If yours does more, call `setup(host, self)` of the result. */
export function genuiExtension(about: Omit<Extension, "components">, register: (genui: GenuiWorker) => void): Facet<PiRoamPrincipal> {
  const components: Registered[] = [];
  register({
    registerComponent: (component: Component, options?: { readonly loadViewData: LoadViewData<never, unknown> }) => {
      const { name, viewData } = component;
      if (Boolean(viewData) !== Boolean(options)) throw new Error(`genui: ${name} needs both viewData and loadViewData, or neither.`);
      components.push({ component, ...(options as Pick<Registered, "loadViewData"> | undefined) });
    },
  } as GenuiWorker);
  return defineFacet((_host, self) => self.contribute(Extensions, { ...about, components }));
}
