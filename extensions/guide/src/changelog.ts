export type Release = { readonly version: string; readonly bigger: string[]; readonly smaller: string[] };

/** What a reader of this page can't use: the changes of Loom's other apps. */
const ELSEWHERE = /^(?:In|The) (?:the )?(?:terminal client|OpenCode|Copilot|Codex|Claude Code)\b/i;

/** Reads the newest `count` releases of a changelog that Changesets wrote. */
export function readChangelog(text: string, count: number): Release[] {
  return text
    .split(/^## /m)
    .slice(1)
    .map((part) => {
      const [version = "", ...rest] = part.split("\n");
      const release: Release = { version: version.trim(), bigger: [], smaller: [] };
      for (const section of rest.join("\n").split(/^### /m).slice(1)) {
        const [kind = "", ...lines] = section.split("\n");
        const entries = lines.join("\n").split(/^- /m).slice(1).map(plain);
        (kind.startsWith("Patch") ? release.smaller : release.bigger).push(...entries.filter((it) => it !== "" && !ELSEWHERE.test(it)));
      }
      return release;
    })
    .filter(({ bigger, smaller }) => bigger.length + smaller.length > 0)
    .slice(0, count);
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
