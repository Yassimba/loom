import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const COMMUNITY = { "dbachelder.threads": "dbachelder/pi-roam-threads", "aisroilov.pager": "IsroilovA/pi-roam-pager" };

/** Has git in `home` fetch stand-ins for the plugins of others, so that no test needs the network. */
function standInForCommunity(home: string) {
  for (const [name, path] of Object.entries(COMMUNITY)) {
    const repository = join(home, "github", path);
    mkdirSync(repository, { recursive: true });
    writeFileSync(join(repository, "plugin.json"), JSON.stringify({ name, version: "1.0.0", title: name, description: "A stand-in." }));
    writeFileSync(join(repository, "server.ts"), 'import { defineFacet } from "@earendil-works/pi-roam/v1";\nexport default defineFacet(() => {});\n');
    const git = (...args: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...args], { cwd: repository });
    git("init", "-q");
    git("add", ".");
    git("commit", "-qm", name);
  }
  writeFileSync(join(home, ".gitconfig"), `[url "file://${home}/github/"]\n  insteadOf = https://github.com/\n[protocol "file"]\n  allow = always\n`);
}

/** Loom links its skills into the home folder: this gives it another than that of whoever runs the test. */
export function temporaryHome() {
  const { HOME, USERPROFILE } = process.env;
  const home = mkdtempSync(join(tmpdir(), "loom-home-"));
  process.env.HOME = process.env.USERPROFILE = home;
  standInForCommunity(home);
  const remove = () => {
    if (HOME) process.env.HOME = HOME;
    if (USERPROFILE) process.env.USERPROFILE = USERPROFILE;
    rmSync(home, { recursive: true, force: true });
  };
  return { home, remove };
}
