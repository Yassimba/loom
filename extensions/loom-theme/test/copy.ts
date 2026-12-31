import { cpSync } from "node:fs";
import { join, resolve } from "node:path";

/** What the theme uses, with the packages those use. */
const PACKAGES = ["@use-gesture", "fuzzysort", "lucide", "thinking-orbs"];

/** Copies the theme and its packages into `folder`. Gives the theme's own folder. */
export function copyTheme(folder: string): string {
  const theme = join(folder, "theme");
  cpSync(resolve(import.meta.dirname, ".."), theme, { recursive: true, filter: (path) => !path.includes("radius-host") });
  for (const name of PACKAGES) cpSync(resolve(import.meta.dirname, "../../../node_modules", name), join(theme, "node_modules", name), { recursive: true });
  return theme;
}
