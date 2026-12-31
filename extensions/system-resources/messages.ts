import { systemResourcesPlugin } from "./plugin.ts";

export const messages = systemResourcesPlugin.messages({
  en: {
    title: "System resources",
    summary: (cpu: string, memory: string, disk: string) => `System resources: CPU ${cpu}, memory ${memory}, disk ${disk}`,
    cpu: "CPU",
    memory: "Memory",
    memoryUsed: (used: string, total: string) => `${used} of ${total}`,
    swapUsed: (used: string) => `${used} swap`,
    disk: "Disk",
    diskFree: (free: string) => `${free} free`,
    network: "Network",
    speeds: (down: string, up: string) => `↓ ${down}/s  ↑ ${up}/s`,
    measuring: "Measuring…",
    programs: "Busiest programs",
  },
});
