// The account at the sidebar's foot, on a desktop only. The foot has no slot for plugins, so a portal puts it there.

import { ButtonLink, Tooltip } from "@earendil-works/elanor-react";
import { useMe, useNarrowViewport } from "@earendil-works/pi-roam/v1/web";
import { MeModalRoute, PersonInitial } from "@earendil-works/pi-roam/v1/web/chrome";
import { useModalRouteHref } from "@earendil-works/pi-roam/v1/web/kit";
import { useEffect, useLayoutEffect, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import styles from "./apps.module.css";

let mounted = 0;
const listeners = new Set<() => void>();

function mount(): () => void {
  const told = () => {
    for (const changed of [...listeners]) changed();
  };
  mounted += 1;
  told();
  return () => {
    mounted -= 1;
    told();
  };
}

const subscribe = (changed: () => void) => {
  listeners.add(changed);
  return () => listeners.delete(changed);
};

/** The title bar hides its account while this is true. */
export function useFootAccount(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => mounted > 0,
    () => false,
  );
}

export function FootAccount() {
  const me = useMe();
  const narrow = useNarrowViewport();
  const href = useModalRouteHref();
  const [foot, setFoot] = useState<Element | null>(null);
  // Runs on every render, because Pi may replace the foot.
  useLayoutEffect(() => {
    if (foot?.isConnected !== true) setFoot(document.querySelector("[data-coding-sidebar] [data-coding-rail-foot]"));
  });
  const name = me?.kind === "person" ? me.name : undefined;
  const drawn = !narrow && foot !== null && name !== undefined;
  useEffect(() => (drawn ? mount() : undefined), [drawn]);
  if (!drawn) return null;
  return createPortal(
    <Tooltip.Root>
      <Tooltip.Trigger
        render={
          <ButtonLink
            aria-label={`${name}, your settings`}
            className={styles.account}
            data-frame-account=""
            density="compact"
            hierarchy="tertiary"
            href={href(MeModalRoute)}
          />
        }
      >
        <PersonInitial name={name} size="small" />
      </Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Positioner side="top">
          <Tooltip.Popup>{name}</Tooltip.Popup>
        </Tooltip.Positioner>
      </Tooltip.Portal>
    </Tooltip.Root>,
    foot,
  );
}
