import { formatBytes, formatNumber } from "@earendil-works/pi-roam/v1";
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import type { ReactNode } from "react";
import { percent } from "../subscriptions/limits.ts";
import type { Program, Reading } from "./contract.ts";
import { messages } from "./messages.ts";
import styles from "./monitor.module.css";
import { share, toneOf } from "./src/share.ts";

const GIGABYTES = { style: "unit", unit: "gigabyte", maximumFractionDigits: 1 } as const;

/** Computers are sold with memory in steps of 1024, and `formatBytes` counts in steps of 1000: it would call 48 GB 51.5 GB. */
const memorySize = (bytes: number) => formatNumber(bytes / 1024 ** 3, GIGABYTES);

type DetailsProps = {
  readonly computer: string;
  readonly now: Reading;
  readonly readings: readonly Reading[];
  readonly programs: readonly Program[];
  readonly shares: { readonly cpu: number; readonly memory: number; readonly disk: number };
};

export function Details({ computer, now, readings, programs, shares }: DetailsProps) {
  const { t } = useMessages(messages);
  const { memory, swapUsed, disk, network } = now;
  const memoryNote = [t("memoryUsed", memorySize(memory.used), memorySize(memory.total)), ...(swapUsed > 0 ? [t("swapUsed", memorySize(swapUsed))] : [])];
  return (
    <>
      <h3 className={styles.computer}>{computer}</h3>
      <div className={styles.meters}>
        <Meter label={t("cpu")} used={shares.cpu}>
          <Trend values={readings.map(({ cpu }) => cpu)} />
        </Meter>
        <Meter label={t("memory")} note={memoryNote.join(" · ")} used={shares.memory}>
          <Trend values={readings.map((reading) => share(reading.memory))} />
        </Meter>
        <Meter label={t("disk")} note={t("diskFree", formatBytes(disk.total - disk.used))} used={shares.disk}>
          <span className={styles.bar}>
            <span style={{ inlineSize: `${shares.disk}%` }} />
          </span>
        </Meter>
        {network ? (
          <p className={styles.network}>
            <span>{t("network")}</span>
            <span>{t("speeds", formatBytes(Math.round(network.down)), formatBytes(Math.round(network.up)))}</span>
          </p>
        ) : null}
      </div>
      <Programs programs={programs} />
    </>
  );
}

function Meter({ label, used, note, children }: { readonly label: string; readonly used: number; readonly note?: string; readonly children: ReactNode }) {
  return (
    <div className={styles.meter} data-tone={toneOf(used)}>
      <span>{label}</span>
      {children}
      <span>{percent(used)}</span>
      {note === undefined ? null : <small>{note}</small>}
    </div>
  );
}

const WIDTH = 100;
const HEIGHT = 24;
const POINTS = 60;

function Trend({ values }: { readonly values: readonly number[] }) {
  const step = WIDTH / (POINTS - 1);
  const start = WIDTH - (values.length - 1) * step;
  const line = values.map((value, at) => `${start + at * step},${HEIGHT - (value / 100) * HEIGHT}`).join(" ");
  return (
    <svg aria-hidden="true" className={styles.trend} preserveAspectRatio="none" viewBox={`0 0 ${WIDTH} ${HEIGHT}`}>
      <polygon points={`${start},${HEIGHT} ${line} ${WIDTH},${HEIGHT}`} />
      <polyline points={line} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

function Programs({ programs }: { readonly programs: readonly Program[] }) {
  const { t } = useMessages(messages);
  return (
    <table className={styles.programs}>
      <thead>
        <tr>
          <th scope="col">{t("programs")}</th>
          <th scope="col">{t("cpu")}</th>
          <th scope="col">{t("memory")}</th>
        </tr>
      </thead>
      <tbody>
        {programs.length === 0 ? (
          <tr>
            <td colSpan={3}>{t("measuring")}</td>
          </tr>
        ) : (
          programs.map(({ name, cpu, memory }) => (
            <tr key={name}>
              <th scope="row" title={name}>
                {name}
              </th>
              <td>{percent(cpu)}</td>
              <td>{memorySize(memory)}</td>
            </tr>
          ))
        )}
      </tbody>
    </table>
  );
}
