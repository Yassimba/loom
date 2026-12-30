import { defineFacet, type Facet, type PiRoamPrincipal, type SessionId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import type { ComponentType } from "react";
import type { Component } from "./contract.ts";
import { genui } from "./plugin.ts";

export type RendererProps<P, V> = {
  readonly parameters: P;
  readonly viewData: V;
  /** The card's chat. */
  readonly session: SessionId;
  /** The conversation in it that the card is in: the main one, or a subagent's. */
  readonly conversation: ConversationKey;
  /** Changes a `binding(...)` parameter. Everything that uses the same `$variable` changes too. */
  readonly set: <K extends keyof P>(name: K, value: P[K]) => void;
};
export type Renderer = { readonly component: Component; readonly render: ComponentType<RendererProps<never, never>> };

export const Renderers = genui.registry<readonly Renderer[], ReadonlyMap<string, Renderer>>("renderers", { version: 1 });

export const rendererKey = (plugin: string, component: string) => `${plugin}/${component}`;

export type GenuiWeb = {
  registerRenderer<P, V>(component: Component<P, V>, render: ComponentType<RendererProps<P, V>>): void;
};

/** The default export of `web.tsx`. If yours does more, call `setup(host, self)` of the result. */
export function genuiExtension(register: (genui: GenuiWeb) => void): Facet<PiRoamPrincipal> {
  const renderers: Renderer[] = [];
  register({ registerRenderer: (component, render) => renderers.push({ component, render } as unknown as Renderer) });
  return defineFacet((_host, self) => self.contribute(Renderers, renderers));
}
