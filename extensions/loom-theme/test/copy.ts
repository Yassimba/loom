import { cpSync } from "node:fs";
import { join, resolve } from "node:path";

/** Copies the theme and the package it uses into `folder`. Gives the theme's own folder. */
export function copyTheme(folder: string): string {
  const theme = join(folder, "theme");
  cpSync(resolve(import.meta.dirname, ".."), theme, { recursive: true, filter: (path) => !path.includes("radius-host") });
  cpSync(resolve(import.meta.dirname, "../../../node_modules/thinking-orbs"), join(theme, "node_modules/thinking-orbs"), { recursive: true });
  return theme;
}
