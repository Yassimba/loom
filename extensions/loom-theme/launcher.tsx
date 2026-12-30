// The Apps view: a list of everything that can open beside a chat.

import { Button, IconButton, Tooltip } from "@earendil-works/elanor-react";
import { useNarrowViewport } from "@earendil-works/pi-roam/v1/web";
import { useSessionTabs } from "@earendil-works/pi-roam/v1/web/coding";
import type { SideCommandsProps, SidePartProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect, useEffectEvent } from "react";
import styles from "./apps.module.css";
import { PinIcon } from "./apps-icons.tsx";
import { type AppRow, areas, openApp, PhoneLink, togglePin, usePins, useRows } from "./area.tsx";
import { useOpened } from "./unread.tsx";

export function Launcher(_props: SidePartProps<undefined>) {
  const tabs = useSessionTabs();
  const { apps, views } = useRows();
  const pins = usePins();
  const narrow = useNarrowViewport();
  const open = (part: string) => {
    if (tabs !== undefined) openApp(tabs, part, narrow);
  };
  return (
    <div className={styles.launcher} data-frame-apps="">
      <PhoneLink />
      <div className={styles.list}>
        <Group onOpen={open} pins={pins} rows={apps} title="Apps" />
        <Group onOpen={open} pins={pins} rows={views} title="Views" />
        <p className={styles.hint}>Pinned items stay in the top bar.</p>
      </div>
    </div>
  );
}

function Group({
  title,
  rows,
  pins,
  onOpen,
}: {
  readonly title: string;
  readonly rows: readonly AppRow[];
  readonly pins: readonly string[];
  readonly onOpen: (part: string) => void;
}) {
  if (rows.length === 0) return null;
  return (
    <section aria-label={title} className={styles.group}>
      <h2 className={styles.label}>{title}</h2>
      {rows.map(({ part, title: name, icon: Icon }) => {
        const pinned = pins.includes(part);
        const label = pinned ? `Unpin ${name} from the top bar` : `Pin ${name} to the top bar`;
        return (
          <div className={styles.row} data-frame-app={part} key={part}>
            <Button
              className={styles.open}
              density="compact"
              hierarchy="tertiary"
              iconStart={
                <span className={styles.tile}>
                  <Icon />
                </span>
              }
              onClick={() => onOpen(part)}
            >
              {name}
            </Button>
            <Tooltip.Root>
              <Tooltip.Trigger
                render={
                  <IconButton
                    aria-label={label}
                    aria-pressed={pinned}
                    className={styles.pin}
                    data-frame-pin={part}
                    density="compact"
                    hierarchy="tertiary"
                    onClick={() => togglePin(part)}
                  />
                }
              >
                <PinIcon />
              </Tooltip.Trigger>
              <Tooltip.Portal>
                <Tooltip.Positioner side="top">
                  <Tooltip.Popup>{pinned ? "Unpin" : "Pin to the top bar"}</Tooltip.Popup>
                </Tooltip.Positioner>
              </Tooltip.Portal>
            </Tooltip.Root>
          </div>
        );
      })}
    </section>
  );
}

/**
 * Runs in every session, also while the launcher is closed. Lets the title bar open the launcher, and clears a chat's
 * "Mark as unread" when the chat opens.
 */
export function LauncherDoor({ session, open }: SideCommandsProps<undefined>) {
  useOpened(session);
  const opened = useEffectEvent(() => open());
  useEffect(() => areas.opener(() => opened()), []);
  return null;
}
