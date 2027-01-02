// Finds the Projections program where the agent works, runs it and installs it.
import type { Context } from "@earendil-works/pi-roam/v1";
import type { ExecutionEnv } from "@earendil-works/pi-roam/v1/worker";

/** The first version whose pages take the colors of the page around them. */
export const VERSION = "0.15.0";
const RELEASES: Readonly<Record<string, readonly [name: string, sha256: string]>> = {
  "Darwin arm64": ["darwin-arm64", "51887b0b0f266310583c6cf328b411dc21dd77533400327e4f1a4889f87a2d35"],
  "Darwin x86_64": ["darwin-amd64", "abc53d739fa6984480e2131ab4028ed75cd90c486ef145cbf6ca30d5f62aee1b"],
  "Linux aarch64": ["linux-arm64", "83699366c84c10284a6ddca552acb2054e60f01300872f289679a5e8d67d9b45"],
  "Linux x86_64": ["linux-amd64", "6c6307393b5e23e8dc886005d2f120731a54bb25e3102d5f9183a527aa80b9dd"],
};
/** A folder of its own, so that the person's own copy stays as it is. */
const OWN = `$HOME/.local/share/loom/projections-${VERSION}`;

export type Ran = { readonly code: number; readonly stdout: string; readonly stderr: string };
export type Run = (command: readonly string[]) => Promise<Ran>;

export const runIn =
  (env: ExecutionEnv, context: Context): Run =>
  async (command) => {
    const said = { stdout: "", stderr: "" };
    const ran = await env.exec(
      command,
      {
        onOutput: (text, _context, { stream }) => {
          said[stream] += text;
        },
      },
      context,
    );
    if (!ran.ok) throw ran.error;
    return { code: ran.value.exitCode, ...said };
  };

export type Found = { readonly program: string } | { readonly old?: string; readonly canInstall: boolean };

/** The first one that is new enough: on the PATH, installed here, or where Projections' own guide puts it. */
export async function findProgram(run: Run): Promise<Found> {
  const script = `uname -sm; for each in "$(command -v projections)" "${OWN}/projections" "$HOME/.local/bin/projections"; do [ -x "$each" ] && printf '%s\\t%s\\n' "$each" "$("$each" --version 2>/dev/null)"; done; true`;
  const [system = "", ...lines] = (await run(["sh", "-c", script])).stdout.trim().split("\n");
  const all = lines.map((line) => {
    const [program = "", said = ""] = line.split("\t");
    return { program, version: /\d+\.\d+\.\d+/.exec(said)?.[0] };
  });
  const found = all.find(({ version }) => version && isNewEnough(version));
  if (found) return { program: found.program };
  const old = all.find(({ version }) => version)?.version;
  return { ...(old && { old }), canInstall: system in RELEASES };
}

export function isNewEnough(version: string): boolean {
  const [has, needs] = [version, VERSION].map((each) => each.split(".").map(Number)) as [number[], number[]];
  const at = needs.findIndex((part, place) => part !== has[place]);
  return at < 0 || (has[at] ?? 0) > (needs[at] ?? 0);
}

export async function install(run: Run): Promise<void> {
  const release = RELEASES[(await run(["uname", "-sm"])).stdout.trim()];
  if (!release) throw new Error("There is no Projections release for this computer.");
  const [name, sha256] = release;
  const url = `https://github.com/githubnext/projections/releases/download/v${VERSION}/gh-projections-${name}`;
  const script = `set -e
mkdir -p "${OWN}"
next=$(mktemp "${OWN}/next.XXXXXX")
trap 'rm -f "$next"' EXIT
curl -fsSL --proto =https --max-time 600 -o "$next" "$1"
sum=$( (sha256sum "$next" 2>/dev/null || shasum -a 256 "$next") | cut -d' ' -f1)
[ "$sum" = "$2" ] || { echo "The downloaded file does not match the Projections release. Nothing was installed." >&2; exit 1; }
chmod 755 "$next"
mv -f "$next" "${OWN}/projections"`;
  const { code, stderr } = await run(["sh", "-c", script, "sh", url, sha256]);
  if (code !== 0) throw new Error(stderr.trim().split("\n").at(-1) || "Projections could not be downloaded.");
}
