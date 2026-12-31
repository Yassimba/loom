import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { accessSync, constants } from "node:fs";
import { chmod, copyFile, mkdir, mkdtemp, readFile, rename, rm } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { delimiter, isAbsolute, join } from "node:path";
import { promisify } from "node:util";
import { PROXY, proxyFrom } from "../../../hosts/proxy.ts";

const run = promisify(execFile);

const VERSION = "0.7.6";
const RELEASES: Record<string, { readonly name: string; readonly sha256: string }> = {
  "darwin-arm64": { name: "darwin_arm64.tar.gz", sha256: "d01a4ef66aa5cd40152fc6481b78def7b6dfefd56da1b26dd1c84b38603de6f6" },
  "darwin-x64": { name: "darwin_amd64.tar.gz", sha256: "7732a5bfa954f559bf0822ada071f32416b8a46e32ad33819c07d5942b29c46e" },
  "linux-arm64": { name: "linux_musl_arm64.tar.gz", sha256: "7b6ea53d1b3b835115074e18bf6794caaf335bbe5b4f45fdb8091a9cf67c633a" },
  "linux-x64": { name: "linux_musl_amd64.tar.gz", sha256: "28b89f8f26540a4c9e6242b3c9fc93bcdd89f4ec0b9c9792895028c53f5bf2bd" },
  "win32-x64": { name: "windows_amd64.zip", sha256: "ae1a33be770d535ee509cff5e8e735ab43fa315f70f391eb25c1ed0bd7fc2484" },
};
const WINDOWS = process.platform === "win32";
const NAME = WINDOWS ? "br.exe" : "br";
/** Use Windows' own tar, because it can open a zip. Git's tar can't, and it may come first on the PATH. */
const system = (name: string) => (WINDOWS ? join(process.env.SystemRoot ?? "C:\\Windows", "System32", `${name}.exe`) : name);
const release = () => RELEASES[`${process.platform}-${process.arch}`];
const ownFolder = () => join(homedir(), ".local/bin");

export const canInstall = () => release() !== undefined;

export function findProgram(path: string): string | undefined {
  return [...path.split(delimiter), ownFolder(), join(homedir(), ".cargo/bin"), "/opt/homebrew/bin", "/usr/local/bin"]
    .filter(isAbsolute)
    .map((folder) => join(folder, NAME))
    .find((file) => {
      try {
        accessSync(file, constants.X_OK);
        return true;
      } catch {
        return false;
      }
    });
}

export function checkSum(bytes: Uint8Array, sha256: string): void {
  if (createHash("sha256").update(bytes).digest("hex") !== sha256) throw new Error("The downloaded file does not match the br release. Nothing was installed.");
}

/** What a program gets that the server starts: the server's own variables, with the PATH and the proxy of the login shell. */
export function environmentFrom(shell: ReadonlyMap<string, string | undefined>, server: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const others = Object.entries(server).filter(([name]) => !PROXY.includes(name));
  const path = shell.get("PATH");
  return { ...Object.fromEntries(others), ...(path && { PATH: path }), ...proxyFrom(shell, server) };
}

export async function install(environment: NodeJS.ProcessEnv): Promise<void> {
  const wanted = release();
  if (!wanted) throw new Error("There is no br release for this computer.");
  const folder = await mkdtemp(join(tmpdir(), "br-"));
  try {
    const file = join(folder, wanted.name);
    const url = `https://github.com/Dicklesworthstone/beads_rust/releases/download/v${VERSION}/br-${VERSION}-${wanted.name}`;
    await run(system("curl"), ["-fsSL", "--proto", "=https", "--max-time", "300", "-o", file, url], { env: environment });
    checkSum(await readFile(file), wanted.sha256);
    await run(system("tar"), ["-xf", file, "-C", folder, NAME]);
    await mkdir(ownFolder(), { recursive: true });
    const next = join(ownFolder(), `.${process.pid}-${NAME}`);
    await copyFile(join(folder, NAME), next);
    await chmod(next, 0o755);
    await rename(next, join(ownFolder(), NAME));
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}
