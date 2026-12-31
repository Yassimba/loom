import { readFileSync } from "node:fs";
import { parse } from "yaml";

/** Reads a skill or subagent: the fields at the top, and the text below them. */
export function readFrontmatter(path) {
  const [, front = "", body = ""] = readFileSync(path, "utf8").match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n([\s\S]*))?$/) ?? [];
  const fields = parse(front) ?? {};
  return { ...fields, description: String(fields.description ?? "").trim(), body: body.trim() };
}
