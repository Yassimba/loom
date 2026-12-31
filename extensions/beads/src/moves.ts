import type { Group } from "../contract.ts";
import type { Section } from "./place.ts";

export type Move = "start" | "release" | "close" | "reopen";

export function moveOf(from: Group, to: Section): Move | undefined {
  if (from === "ready" && to === "working") return "start";
  if (from === "working" && to === "ready") return "release";
  if (from === "done" && to === "ready") return "reopen";
  // br refuses to close a blocked bead.
  if (to === "done" && from !== "done" && from !== "blocked") return "close";
  return undefined;
}
