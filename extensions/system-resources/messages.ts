import { systemResourcesPlugin } from "./plugin.ts";

export const messages = systemResourcesPlugin.messages({
  en: {
    title: "System resources",
    summary: (cpu: string, memory: string, disk: string) => `System resources: CPU ${cpu}, memory ${memory}, disk ${disk}`,
    cpu: "CPU",
    memory: "Memory",
    disk: "Disk",
    network: "Network",
    down: (speed: string) => `↓ ${speed}/s`,
    up: (speed: string) => `↑ ${speed}/s`,
  },
});
