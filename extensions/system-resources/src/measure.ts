import { statfs } from "node:fs/promises";
import { cpus, homedir, totalmem } from "node:os";
import { setTimeout as sleep } from "node:timers/promises";
import { currentLoad, mem, networkStats, powerShellRelease, processes } from "systeminformation";
import type { Program, Reading } from "../contract.ts";
import { busiest } from "./programs.ts";

const FRESH_MS = 2_000;
const PAUSE_MS = 15_000;
/** The library answers from memory when it is asked again within half a second. */
const BASELINE_MS = 600;

/**
 * Measures once for everyone who asks at the same time. The library compares with its previous call, so after a pause it
 * would answer with an average over that whole pause: then this takes a new baseline first.
 */
function shared<T>(measure: () => Promise<T>): () => Promise<T> {
  let last: { readonly at: number; readonly value: T } | undefined;
  let running: Promise<T> | undefined;
  const run = async () => {
    if (last === undefined || performance.now() - last.at > PAUSE_MS) {
      await measure();
      await sleep(BASELINE_MS);
    }
    const value = await measure();
    last = { at: performance.now(), value };
    releaseWhenIdle();
    return value;
  };
  return async () => {
    if (last !== undefined && performance.now() - last.at < FRESH_MS) return last.value;
    running ??= run().finally(() => {
      running = undefined;
    });
    return running;
  };
}

let idle: NodeJS.Timeout | undefined;

/** On Windows the library keeps PowerShell processes open, which nobody needs once the page is closed. */
function releaseWhenIdle(): void {
  if (process.platform !== "win32") return;
  clearTimeout(idle);
  idle = setTimeout(() => void powerShellRelease(), PAUSE_MS).unref();
}

export const readResources: () => Promise<Reading> = shared(async () => {
  // `statfs` gives the disk with the person's files. The library lists every volume, and on macOS its "/" is the read-only system.
  const [load, memory, [network], disk] = await Promise.all([currentLoad(), mem(), networkStats(), statfs(homedir())]);
  return {
    at: Date.now(),
    cpu: load.currentLoad,
    memory: { used: memory.total - memory.available, total: memory.total },
    swapUsed: memory.swapused,
    disk: { used: (disk.blocks - disk.bavail) * disk.bsize, total: disk.blocks * disk.bsize },
    network: network && network.rx_sec !== null && network.tx_sec !== null ? { down: network.rx_sec, up: network.tx_sec } : null,
  };
});

export const readPrograms: () => Promise<Program[]> = shared(async () => {
  const { list } = await processes();
  return busiest(list, { platform: process.platform, cores: cpus().length, memory: totalmem() });
});
