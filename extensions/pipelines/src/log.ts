import { stripVTControlCharacters } from "node:util";

const NOISE = /^(ERROR: Job failed|Cleaning up project|Uploading artifacts for failed|Running after_script|Post job cleanup|##\[error\]Process completed)/;
const LINES = 12;

export function endOfLog(log: string): string {
  const lines = stripVTControlCharacters(log)
    .replace(/section_(start|end):\S*/g, "")
    .split("\n")
    .map((line) => line.replace(/\r$/, "").split("\r").at(-1) ?? "")
    .map((line) => line.replace(/^\uFEFF?\d{4}-\d\d-\d\dT[\d:.]+Z (?:\d\d[OE]\+? ?)?/, "").trimEnd())
    .filter((line) => line !== "" && !/^##\[(end)?group\]/.test(line));
  const end = lines.findIndex((line) => NOISE.test(line));
  const said = end > 0 ? lines.slice(0, end) : lines;
  return said
    .slice(-LINES)
    .map((line) => line.slice(0, 400))
    .join("\n");
}
