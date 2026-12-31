import { cpSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

export const REPO = mkdtempSync(join(tmpdir(), "whiteboard-"));
cpSync(resolve(import.meta.dirname, ".."), join(REPO, "extensions/whiteboard"), { recursive: true });
writeFileSync(join(REPO, "package.json"), JSON.stringify({ type: "module", workspaces: ["extensions/*"], chord: { plugins: ["extensions/whiteboard"] } }));
process.on("exit", () => rmSync(REPO, { recursive: true, force: true }));
