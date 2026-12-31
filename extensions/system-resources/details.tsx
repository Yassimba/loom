import { formatBytes, formatNumber } from "@earendil-works/pi-roam/v1";
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import type { ReactNode } from "react";
import { percent } from "../subscriptions/limits.ts";
import type { Program, Programs, Reading } from "./contract.ts";
import { messages } from "./messages.ts";
import styles from "./monitor.module.css";
import { downloads, KEPT } from "./src/history.ts";
import { type Shares, type Tone, toneOf } from "./src/share.ts";

const GIGABYTES = { style: "unit", unit: "gigabyte", minimumFractionDigits: 1, maximumFractionDigits: 1 } as const;

/** Computers are sold with memory in steps of 1024, and `formatBytes` counts in steps of 1000. */
const memorySize = (bytes: number) => formatNumber(bytes / 1024 ** 3, GIGABYTES);

/** Two digits are enough to follow a speed, and keep the row from jumping. */
const speed = (bytes: number) => formatBytes(Number(bytes.toPrecision(2)));

type DetailsProps = { readonly readings: readonly Reading[]; readonly shares: Shares; readonly programs: Programs };

export function Details({ readings, shares, programs }: DetailsProps) {
  const { t } = useMessages(messages);
  const network = readings.at(-1)?.network;
  return (
    <>
      <Resource name={t("cpu")} now={percent(shares.cpu)} tone={toneOf(shares.cpu)}>
        <Trend values={readings.map(({ cpu }) => cpu)} />
        <Users format={percent} programs={programs.cpu} />
      </Resource>
      <Resource name={t("memory")} now={percent(shares.memory)} tone={toneOf(shares.memory)}>
        <Bar used={shares.memory} />
        <Users format={memorySize} programs={programs.memory} />
      </Resource>
      {network ? (
        <Resource
          name={t("network")}
          now={
            <>
              <small>{t("up", speed(network.up))}</small>
              {t("down", speed(network.down))}
            </>
          }
        >
          <Trend values={downloads(readings)} />
        </Resource>
      ) : null}
      <Resource name={t("disk")} now={percent(shares.disk)} tone={toneOf(shares.disk)}>
        <Bar used={shares.disk} />
      </Resource>
    </>
  );
}

type ResourceProps = { readonly name: string; readonly now: ReactNode; readonly tone?: Tone; readonly children: ReactNode };

function Resource({ name, now, tone, children }: ResourceProps) {
  return (
    <section data-tone={tone}>
      <h3 className={styles.row}>
        <span>{name}</span>
        <span>{now}</span>
      </h3>
      {children}
    </section>
  );
}

function Bar({ used }: { readonly used: number }) {
  return (
    <div className={styles.bar}>
      <div style={{ inlineSize: `${used}%` }} />
    </div>
  );
}

/** Percentages over time, with the newest at the right edge. */
function Trend({ values }: { readonly values: readonly number[] }) {
  const first = KEPT - values.length;
  const line = values.map((value, at) => `${first + at},${100 - value}`).join(" ");
  return (
    <svg aria-hidden="true" className={styles.trend} preserveAspectRatio="none" viewBox={`0 0 ${KEPT - 1} 100`}>
      <polygon points={`${first},100 ${line} ${KEPT - 1},100`} />
      <polyline points={line} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

function Users({ programs, format }: { readonly programs: readonly Program[]; readonly format: (used: number) => string }) {
  return (
    <ul className={styles.programs}>
      {programs.map(({ name, used }) => (
        <li className={styles.row} key={name}>
          <span title={name}>{name}</span>
          <span>{format(used)}</span>
        </li>
      ))}
    </ul>
  );
}
