import type { Program, Programs } from "../contract.ts";

const SHOWN = 3;
const WINDOWS_IDLE_PID = 0;
/** Chrome and Electron apps run most of their work in processes such as "Google Chrome Helper (Renderer)" on macOS. */
const HELPER = / Helper( \(.*\))?$/;
const SYSTEM_WORDS = /^com\.apple\.|\.exe$/gi;

type Process = { readonly pid: number; readonly name: string; readonly cpu: number; readonly memRss: number };
type Computer = { readonly platform: NodeJS.Platform; readonly cores: number };

/** Adds up the processes of each program and gives the ones that take the most of the processor, and of the memory. */
export function busiest(processes: readonly Process[], { platform, cores }: Computer): Programs {
  const cpu = new Map<string, number>();
  const memory = new Map<string, number>();
  for (const { pid, name: process, cpu: load, memRss } of processes) {
    if (pid === WINDOWS_IDLE_PID) continue;
    const name = process.replace(HELPER, "").replace(SYSTEM_WORDS, "");
    // On macOS the library gives the share of one core, elsewhere that of the whole computer.
    cpu.set(name, (cpu.get(name) ?? 0) + (platform === "darwin" ? load / cores : load));
    memory.set(name, (memory.get(name) ?? 0) + memRss * 1024);
  }
  return { cpu: largest(cpu), memory: largest(memory) };
}

function largest(used: ReadonlyMap<string, number>): Program[] {
  return [...used]
    .sort(([, a], [, b]) => b - a)
    .slice(0, SHOWN)
    .map(([name, used]) => ({ name, used }));
}
