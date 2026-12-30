// The account at the sidebar's foot, at its start: the person's initial in a circle and nothing else, their name its
// tooltip and its accessible name; a link to their own settings over the page shown (the one the title bar's account is). The foot has no slot, so a section
// of the rail puts it there by a portal, as Limits puts its rings; while it is there the title bar draws no account
// (bar.tsx reads `footAccount`). A desktop's sidebar only: on a phone Pi's own account stays in the bar.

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

/** Whether the account is drawn at a sidebar's foot now. */
export function useFootAccount(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => mounted > 0,
    () => false,
  );
}

/** The account at the foot (see the file's head); nothing while nobody is signed in or the foot isn't drawn. */
export function FootAccount() {
  const me = useMe();
  const narrow = useNarrowViewport();
  const href = useModalRouteHref();
  const [foot, setFoot] = useState<Element | null>(null);
  // The foot is drawn beside the rail, in the same commit; looked for again in case Pi drew another since.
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
