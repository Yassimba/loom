import { contribute, type FacetHost, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { Components, componentOf } from "@earendil-works/pi-roam/v1/web";
import type { ComponentEntry, ComponentToken } from "@earendil-works/pi-roam/v1/web/kit";
import type { ComponentType } from "react";

/** Only one plugin can replace a component, so this steps aside while a plugin offers the component `unless`. */
export function standIn<Props>(
  host: FacetHost<PiRoamPrincipal>,
  id: string,
  token: ComponentToken<Props>,
  around: (BuiltIn: ComponentType<Props>) => ComponentType<Props>,
  unless?: ComponentToken<never>,
): void {
  contribute(host, id, (self) => {
    const none: readonly ComponentEntry[] = [];
    const replacing = self.writable(none);
    self.contribute(Components, replacing);
    let own: readonly ComponentEntry[] | undefined;
    self.on(self.registry(Components), ({ value: all }) => {
      const BuiltIn = all.get(token.name)?.value.component as ComponentType<Props> | undefined;
      if (BuiltIn === undefined) return;
      const taken = unless !== undefined && all.has(unless.name);
      if (!taken) own ??= [componentOf(token, around(BuiltIn), { replaces: true })];
      const now = taken ? none : own;
      if (now && replacing.value !== now) replacing.set(now);
    });
  });
}
