// Finds which beads a project uses, and tells when they changed.
import { existsSync, readFileSync } from "node:fs";
import { stat } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

/** The folder that holds the `.beads` a project uses: its own, or one above it, as br looks. */
export function holderOf(folder: string): string | undefined {
  for (let at = folder; at !== homedir() && at !== dirname(at); at = dirname(at)) if (existsSync(join(at, ".beads"))) return at;
  return undefined;
}

/** Whether they are of `bd`, the Go version of beads. It keeps them in Dolt, and br must not touch those. */
export function isOfBd(holder: string): boolean {
  try {
    return readFileSync(join(holder, ".beads/metadata.json"), "utf8").includes('"dolt"');
  } catch {
    return false;
  }
}

/** Changes when somebody writes a bead, or when git brings some. */
export async function stampOf(holder: string): Promise<string> {
  const stamps = ["issues.jsonl", "beads.db", "beads.db-wal"].map(async (name) => {
    const found = await stat(join(holder, ".beads", name)).catch(() => undefined);
    return found ? `${found.mtimeMs}:${found.size}` : "";
  });
  return (await Promise.all(stamps)).join(" ");
}
