import { existsSync, readFileSync } from "node:fs";
import { stat } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

export function nearestBeadsFolder(folder: string): string | undefined {
  for (let at = folder; at !== homedir() && at !== dirname(at); at = dirname(at)) if (existsSync(join(at, ".beads"))) return at;
  return undefined;
}

/** Whether these beads belong to `bd`, the Go version of beads. It stores them in Dolt, and br must not touch them. */
export function isOfBd(holder: string): boolean {
  try {
    return readFileSync(join(holder, ".beads/metadata.json"), "utf8").includes('"dolt"');
  } catch {
    return false;
  }
}

export async function stampOf(holder: string): Promise<string> {
  const stamps = ["issues.jsonl", "beads.db", "beads.db-wal"].map(async (name) => {
    const found = await stat(join(holder, ".beads", name)).catch(() => undefined);
    return found ? `${found.mtimeMs}:${found.size}` : "";
  });
  return (await Promise.all(stamps)).join(" ");
}

const TRIES = 3;

/** Reads again if the files changed meanwhile. br changes them itself when it takes in a new `issues.jsonl`. */
export async function readUnchanged<T>(stampNow: () => Promise<string>, read: () => Promise<T>): Promise<{ stamp: string; value: T }> {
  let before = await stampNow();
  for (let tries = 1; ; tries++) {
    const value = await read();
    const after = await stampNow();
    if (after === before) return { stamp: after, value };
    if (tries === TRIES) return { stamp: "", value };
    before = after;
  }
}
