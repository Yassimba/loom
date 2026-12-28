import { existsSync, readdirSync, realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, isAbsolute, join, resolve, sep } from "node:path";

const INSTRUCTION_FILES = ["AGENTS.md", "CLAUDE.md"] as const;
export function footerStatus(directories: string[]): string | undefined {
  if (directories.length === 0) return undefined;
  return `added dirs ${directories.map((directory) => basename(directory)).join(", ")}`;
}

function expandHome(input: string): string {
  if (input === "~") return homedir();
  if (input.startsWith("~/") || input.startsWith(`~${sep}`)) return join(homedir(), input.slice(2));
  return input;
}

export function absoluteDirectory(input: string, cwd: string): string | undefined {
  if (!input.trim()) return undefined;
  const expanded = expandHome(input.trim());
  const candidate = isAbsolute(expanded) ? expanded : resolve(cwd, expanded);
  try {
    return statSync(candidate).isDirectory() ? realpathSync(candidate) : undefined;
  } catch {
    return undefined;
  }
}

function splitCompletionPrefix(prefix: string): { parentText: string; fragment: string } {
  const slash = Math.max(prefix.lastIndexOf("/"), prefix.lastIndexOf("\\"));
  if (slash < 0) return { parentText: "", fragment: prefix };
  return { parentText: prefix.slice(0, slash + 1), fragment: prefix.slice(slash + 1) };
}

export function completeDirectories(prefix: string, cwd: string) {
  const { parentText, fragment } = splitCompletionPrefix(prefix === "." || prefix === ".." ? prefix + sep : prefix);
  const parent = absoluteDirectory(parentText || ".", cwd);
  if (!parent) return null;
  try {
    const items = readdirSync(parent, { withFileTypes: true })
      .filter((e) => e.isDirectory() && e.name.startsWith(fragment))
      // Not `\\` on Windows: in Pi's editor, Enter after a backslash starts a new line. Windows takes `/` too.
      .map((e) => ({ label: `${e.name}/`, value: `${parentText + e.name}/` }));
    return items.length ? items : null;
  } catch {
    return null;
  }
}

export function directoryContext(path: string) {
  const files = INSTRUCTION_FILES.filter((name) => existsSync(join(path, name)));
  return JSON.stringify({ path, instructionFiles: files });
}

export function completeAddedDirectories(prefix: string, directories: string[]) {
  const items = directories
    .filter((directory) => directory.startsWith(prefix) || basename(directory).startsWith(prefix))
    .map((directory) => ({
      value: directory,
      label: basename(directory),
      description: directory,
    }));
  return items.length > 0 ? items : null;
}

export function matchAddedDirectory(directories: string[], input: string, cwd: string): string | undefined {
  const trimmed = input.trim();
  if (!trimmed) return undefined;
  const absolute = absoluteDirectory(trimmed, cwd);
  if (absolute && directories.includes(absolute)) return absolute;
  const matches = directories.filter((directory) => directory === trimmed || basename(directory) === trimmed);
  return matches.length === 1 ? matches[0] : undefined;
}
