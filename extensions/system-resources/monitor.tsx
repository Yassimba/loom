import { type Held, Popover, useAction, useHeld, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useEffectEvent } from "react";
import { percent } from "../subscriptions/limits.ts";
import { useStayingPopup } from "../subscriptions/staying-popup.ts";
import { SystemResources } from "./contract.ts";
import { Details } from "./details.tsx";
import { messages } from "./messages.ts";
import styles from "./monitor.module.css";
import { type Shares, share, toneOf } from "./src/share.ts";

const POLL_MS = 3_000;
const READ = ["readings", "programs"] as const;

type Resources = Held<typeof SystemResources, typeof READ>;

export function Monitor() {
  const hold = useHeld(SystemResources, {}, READ);
  return hold.kind === "ready" ? <MonitorButton resources={hold.held} /> : null;
}

function MonitorButton({ resources }: { readonly resources: Resources }) {
  const { t } = useMessages(messages);
  const popup = useStayingPopup();
  usePolling(resources, popup.open);
  const { readings, programs } = resources.data;
  const reading = readings.at(-1);
  if (reading === undefined) return null;
  const shares: Shares = { cpu: reading.cpu, memory: share(reading.memory), disk: share(reading.disk) };
  return (
    <Popover.Root popup={popup}>
      <Popover.Trigger
        aria-label={t("summary", percent(shares.cpu), percent(shares.memory), percent(shares.disk))}
        className={styles.mark}
        closeDelay={80}
        data-system-resources=""
        delay={0}
        openOnHover
      >
        <svg aria-hidden="true" viewBox="0 0 28 28">
          {Object.entries(shares).map(([name, used], at) => (
            <g data-bar={name} data-tone={toneOf(used)} key={name}>
              <rect height="12" rx="1" width="2" x={8 + at * 5} y="8" />
              <rect height={(used / 100) * 12} rx="1" width="2" x={8 + at * 5} y={20 - (used / 100) * 12} />
            </g>
          ))}
        </svg>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner align="end" side="top" sideOffset={4}>
          <Popover.Popup aria-label={t("title")} className={styles.popup} data-system-resources-details="">
            <Details programs={programs} readings={readings} shares={shares} />
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

function usePolling({ plain: { refresh } }: Resources, details: boolean): void {
  const { overlap } = useAction();
  const read = useEffectEvent(() => {
    if (document.visibilityState === "visible") void overlap((ctx) => refresh({ details }, ctx));
  });
  useEffect(() => {
    const again = () => read();
    again();
    const timer = setInterval(again, POLL_MS);
    document.addEventListener("visibilitychange", again);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", again);
    };
  }, [details]);
}
