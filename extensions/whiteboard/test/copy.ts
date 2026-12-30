import { cpSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { REACT_FLOW } from "./react-flow.ts";

/** A repo with only Whiteboard: Roam builds no plugin whose repo holds the running Roam, as this one's node_modules does. */
export const REPO = mkdtempSync(join(tmpdir(), "whiteboard-"));
for (const path of ["extensions/whiteboard", ...REACT_FLOW.map((name) => `node_modules/${name}`)])
  cpSync(resolve(import.meta.dirname, "../../..", path), join(REPO, path), { recursive: true });
writeFileSync(join(REPO, "package.json"), JSON.stringify({ type: "module", workspaces: ["extensions/*"], chord: { plugins: ["extensions/whiteboard"] } }));
process.on("exit", () => rmSync(REPO, { recursive: true, force: true }));
