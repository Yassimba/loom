import type { Program } from "../contract.ts";

const SHOWN = 5;
const WINDOWS_IDLE_PID = 0;
/** Chrome and Electron apps run most of their work in processes such as "Google Chrome Helper (Renderer)" on macOS. */
const HELPER = / Helper( \(.*\))?$/;

type Process = { readonly pid: number; readonly name: string; readonly cpu: number; readonly memRss: number };
type Computer = { readonly platform: NodeJS.Platform; readonly cores: number; readonly memory: number };

/** Adds up the processes of each program and gives the ones that take the largest share of the processor or the memory. */
export function busiest(processes: readonly Process[], { platform, cores, memory }: Computer): Program[] {
  const programs = new Map<string, Program>();
  for (const { pid, name: process, cpu, memRss } of processes) {
    if (pid === WINDOWS_IDLE_PID) continue;
    const name = process.replace(HELPER, "");
    const sum = programs.get(name) ?? { name, cpu: 0, memory: 0 };
    // On macOS the library gives the share of one core, elsewhere that of the whole computer.
    const share = platform === "darwin" ? cpu / cores : cpu;
    programs.set(name, { name, cpu: sum.cpu + share, memory: sum.memory + memRss * 1024 });
  }
  const weight = (program: Program) => Math.max(program.cpu / 100, program.memory / memory);
  return [...programs.values()].sort((a, b) => weight(b) - weight(a)).slice(0, SHOWN);
}
