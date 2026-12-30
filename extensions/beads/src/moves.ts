// What it means to drag a bead from one column to another. Any other move does nothing.
import type { Group } from "../contract.ts";

export type Move = "start" | "release" | "close" | "reopen";

export function moveOf(from: Group, to: Group): Move | undefined {
  if (from === "ready" && to === "working") return "start";
  if (from === "working" && to === "ready") return "release";
  if (from === "done" && to === "ready") return "reopen";
  // br does not close what still waits for something.
  if (to === "done" && from !== "done" && from !== "blocked") return "close";
  return undefined;
}
