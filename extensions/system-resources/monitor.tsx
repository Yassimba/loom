import { createPortal, type Held, Popover, useAction, useHeld, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useEffectEvent } from "react";
import { percent } from "../subscriptions/limits.ts";
import { useRailSlots } from "../subscriptions/rail-slot.ts";
import { useStayingPopup } from "../subscriptions/staying-popup.ts";
import { SystemResources } from "./contract.ts";
import { Details } from "./details.tsx";
import { messages } from "./messages.ts";
import styles from "./monitor.module.css";
import { share, toneOf } from "./src/share.ts";

const POLL_MS = 3_000;
const READ = ["computer", "readings", "programs"] as const;

type Resources = Held<typeof SystemResources, typeof READ>;

export function Monitor() {
  const hold = useHeld(SystemResources, {}, READ);
  const slots = useRailSlots();
  if (hold.kind !== "ready") return null;
  return slots.map(({ slot, collapsed }, at) => createPortal(<MonitorButton collapsed={collapsed} resources={hold.held} />, slot, `${at}`));
}

function MonitorButton({ resources, collapsed }: { readonly resources: Resources; readonly collapsed: boolean }) {
  const { t } = useMessages(messages);
  const popup = useStayingPopup();
  usePolling(resources, popup.open);
  const { computer, readings, programs } = resources.data;
  const now = readings.at(-1);
  if (now === undefined) return null;
  const shares = { cpu: now.cpu, memory: share(now.memory), disk: share(now.disk) };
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
              <rect height="16" rx="2" width="4" x={5 + at * 7} y="6" />
              <rect height={(used / 100) * 16} rx="2" width="4" x={5 + at * 7} y={22 - (used / 100) * 16} />
            </g>
          ))}
        </svg>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner align={collapsed ? "end" : "start"} side={collapsed ? "inline-end" : "top"} sideOffset={4}>
          <Popover.Popup aria-label={t("title")} className={styles.popup} data-system-resources-details="">
            <Details computer={computer} now={now} programs={programs} readings={readings} shares={shares} />
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

function usePolling({ plain: { refresh } }: Resources, programs: boolean): void {
  const { overlap } = useAction();
  const read = useEffectEvent(() => {
    if (document.visibilityState === "visible") void overlap((ctx) => refresh({ programs }, ctx));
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
  }, [programs]);
}
