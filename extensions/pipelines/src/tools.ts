// Runs `gh` and `glab`. They hold your sign-ins and make the requests, so no token ever gets here.
import { execFile } from "node:child_process";
import { homedir } from "node:os";
import { delimiter, join } from "node:path";
import type { RunTool } from "./forge.ts";

const TIMEOUT_MS = 30_000;
const MAX_BYTES = 32 * 1024 * 1024;

/** Why a tool gave no answer. */
export class ToolError extends Error {
  readonly why: "missing" | "signedOut" | "refused" | "unreachable";

  constructor(why: ToolError["why"], text: string) {
    super(text);
    this.why = why;
  }
}

function parsed(text: string): { data?: unknown; message?: unknown; error?: unknown } | undefined {
  try {
    return JSON.parse(text) ?? undefined;
  } catch {
    return undefined;
  }
}

const textOf = (it: unknown) => (typeof it === "string" ? it : it === undefined ? undefined : JSON.stringify(it));

/** What a failed call means. `stdout` holds the answer of the site, if there was one. */
export function errorOf(stdout: string, stderr: string): ToolError {
  const answer = parsed(stdout);
  const said = textOf(answer?.message) ?? textOf(answer?.error) ?? stderr.trim().split("\n")[0] ?? "";
  if (/\b401\b|bad credentials|invalid_token|gh auth login|glab auth login|not logged in/i.test(`${stderr} ${stdout.slice(0, 2000)}`))
    return new ToolError("signedOut", said);
  return new ToolError(answer || /HTTP \d{3}|\b(403|404|405|406|409|422)\b/.test(stderr) ? "refused" : "unreachable", said.slice(0, 300));
}

/** `path` gives the PATH of the login shell: a server started from the Dock doesn't have it. */
export function toolRunner(path: () => Promise<string>): RunTool {
  return async (tool, args) => {
    const folders = [await path(), process.env.PATH ?? "", join(homedir(), ".local/bin"), "/opt/homebrew/bin", "/usr/local/bin"];
    const env = { ...process.env, PATH: folders.filter(Boolean).join(delimiter), GH_PROMPT_DISABLED: "1", GLAB_CHECK_UPDATE: "false", NO_COLOR: "1" };
    return new Promise((resolve, reject) => {
      // Not in a repository: the tools would guess things from it.
      execFile(tool, [...args], { env, cwd: homedir(), timeout: TIMEOUT_MS, maxBuffer: MAX_BYTES }, (error, stdout, stderr) => {
        if (!error) return resolve(stdout);
        if ("code" in error && error.code === "ENOENT") return reject(new ToolError("missing", `${tool} is not installed`));
        // One repository that is gone makes `gh` fail, with the answer for all others.
        if (parsed(stdout)?.data) return resolve(stdout);
        reject(errorOf(stdout, stderr));
      });
    });
  };
}
