export type Release = { readonly version: string; readonly changes: readonly string[] };

/** What a reader of this page can't use: the changes of Loom's other apps. */
const ELSEWHERE = /^(?:In|The) (?:the )?(?:terminal client|OpenCode|Copilot|Codex|Claude Code)\b/i;

/** Reads a changelog that Changesets wrote. It puts the biggest changes of a release first. */
export function readChangelog(text: string): Release[] {
  return text
    .split(/^## /m)
    .slice(1)
    .map((part) => {
      const [version = "", ...rest] = part.split("\n");
      const entries = rest
        .join("\n")
        .replace(/^### .*$/gm, "")
        .split(/^- /m)
        .slice(1)
        .map(plain);
      return { version: version.trim(), changes: entries.filter((it) => it !== "" && !ELSEWHERE.test(it)) };
    })
    .filter(({ changes }) => changes.length > 0);
}

/** Drops the commit, and "In Pi Roam", because that is where people read this. */
function plain(entry: string): string {
  const said = entry
    .replace(/^[0-9a-f]{7,40}: /, "")
    .replace(/^In Pi Roam,? /, "")
    .replace(/\n {2}/g, "\n")
    .trim();
  return said.charAt(0).toUpperCase() + said.slice(1);
}
