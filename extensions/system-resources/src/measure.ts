import { statfs } from "node:fs/promises";
import { cpus, freemem, homedir, networkInterfaces, totalmem } from "node:os";
import { currentLoad, mem, networkInterfaceDefault, networkStats, powerShellRelease, processes } from "systeminformation";
import type { Programs, Reading } from "../contract.ts";
import { PAUSE_MS } from "./history.ts";
import { busiest } from "./programs.ts";
import { shared } from "./shared.ts";

/** Node reads the processor and the disk by itself. For the rest the library starts programs, so ask for that less often. */
const LIVE_MS = 2_000;
const STEADY_MS = 5_000;
/** For when only the bars show. Less than `PAUSE_MS`, so that a speed is the average since the last one. */
const BACKGROUND_MS = 10_000;

const processor = shared(async () => ({ at: Date.now(), cpu: (await currentLoad()).currentLoad }), { compares: true });

const memory = shared(
  async () => {
    // On Windows the library gives this same number, but starts PowerShell for the swap.
    if (process.platform === "win32") return { used: totalmem() - freemem(), total: totalmem() };
    const { total, available } = await mem();
    return { used: total - available, total };
  },
  { compares: false },
);

let route: { readonly interfaces: string; readonly name: string } | undefined;

/** Finding the interface costs as much as measuring it, so this only looks again when the computer's connections change. */
async function connected(): Promise<string> {
  const interfaces = JSON.stringify(networkInterfaces());
  if (route?.interfaces !== interfaces) route = { interfaces, name: await networkInterfaceDefault() };
  return route.name;
}

const network = shared(
  async () => {
    const name = await connected();
    const [stats] = name ? await networkStats(name) : [];
    return stats && stats.rx_sec !== null && stats.tx_sec !== null ? { down: stats.rx_sec, up: stats.tx_sec } : null;
  },
  { compares: true },
);

const programs = shared(
  async () => {
    const { list } = await processes();
    return busiest(list, { platform: process.platform, cores: cpus().length });
  },
  // macOS itself keeps the load of each program.
  { compares: process.platform !== "darwin" },
);

/** `details`: someone looks at the numbers, so keep them live. */
export async function readResources(details: boolean): Promise<Reading> {
  releaseWhenIdle();
  const [{ at, cpu }, memoryNow, networkNow, disk] = await Promise.all([
    processor(LIVE_MS),
    memory(details ? STEADY_MS : BACKGROUND_MS),
    network(details ? LIVE_MS : BACKGROUND_MS),
    // This gives the disk with the person's files. The library lists every volume, and on macOS its "/" is the read-only system.
    statfs(homedir()),
  ]);
  return {
    at,
    cpu,
    memory: memoryNow,
    disk: { used: (disk.blocks - disk.bavail) * disk.bsize, total: disk.blocks * disk.bsize },
    network: networkNow,
  };
}

export const readPrograms = (): Promise<Programs> => programs(STEADY_MS);

let idle: NodeJS.Timeout | undefined;

/** On Windows the library keeps PowerShell processes open, which nobody needs once the page is closed. */
function releaseWhenIdle(): void {
  if (process.platform !== "win32") return;
  clearTimeout(idle);
  idle = setTimeout(() => void powerShellRelease(), PAUSE_MS).unref();
}
