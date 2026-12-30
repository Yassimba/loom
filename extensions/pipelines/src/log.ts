// The part of a job's log that says why it failed.
const NOISE = /^(ERROR: Job failed|Cleaning up project|Uploading artifacts for failed|Running after_script|Post job cleanup|##\[error\]Process completed)/;
const COLOUR = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*[A-Za-z]`, "g");
const LINES = 12;

export function endOfLog(log: string): string {
  const lines = log
    .replace(COLOUR, "")
    .replace(/section_(start|end):\S*/g, "")
    // A line that a progress bar wrote over: its last state.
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

const STAMP = /^(\[?\d{4}-\d\d-\d\d[T ]\d\d:\d\d:\d\d(?:[.,]\d+)?(?:Z|[+-]\d\d:?\d\d)?\]?|\d\d:\d\d:\d\d(?:[.,]\d+)?)\s+/;
const BAD = /\b(error|fatal|exception|failed|failure|denied|not found|no such)\b|\w(Error|Exception)\b|✖|✕|❌/i;
const FINE = /\b(0|no) (errors?|failed|failures?)\b|\bINFO\b/;
const SHOWN = 8;

/** The lines to show of the end of a log: without the times before them, and around the last that says what is wrong. */
export function linesOf(end: string): { text: string; bad: boolean }[] {
  if (end === "") return [];
  const lines = end.split("\n").map((line) => {
    const text = line.replace(STAMP, "");
    return { text, bad: BAD.test(text) && !FINE.test(text) };
  });
  const last = lines.findLastIndex(({ bad }) => bad);
  const from = Math.max(0, last < 0 ? lines.length - SHOWN : Math.min(lines.length - SHOWN, last - 3));
  // What was set up before the command that went wrong says nothing about why.
  const command = last < 0 ? -1 : lines.findLastIndex(({ text }, at) => at < last && text.startsWith("$ "));
  const start = Math.max(from, command);
  return lines.slice(start, start + SHOWN);
}
