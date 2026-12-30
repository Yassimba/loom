// Tells the agents of a project with beads how to use br under the name of their chat, and what a bead in a message is.
import { posix, win32 } from "node:path";
import { type Context, contribute, defineFacet } from "@earendil-works/pi-roam/v1";
import { defineExtension, type ExecutionEnv, section, WorkerRuntime } from "@earendil-works/pi-roam/v1/worker";
import { HarnessPlugins } from "@earendil-works/pi-roam/v1/worker/harness";
import { type ExpandAt, mentionExpander } from "@earendil-works/pi-roam/v1/worker/mentions";
import { BeadMention, type BeadSubject } from "./mention.ts";
import { beads } from "./plugin.ts";
import { actorOf } from "./src/actor.ts";
import { briefOf } from "./src/brief.ts";

/** Where br can be on the agent's computer. Pi installs it in the folder of the others, which is not on every PATH. */
const PLACES = ["br", "~/.local/bin/br", "~/.local/bin/br.exe"];

/** What runs br there; none when it is not installed. */
async function programOn(env: ExecutionEnv, context: Context): Promise<string | undefined> {
  for (const place of PLACES) {
    const path = place.startsWith("~") ? await env.absolutePath(place, context) : undefined;
    if (path && !path.ok) continue;
    const program = path?.value ?? place;
    const ran = await env.exec([program, "--version"], { timeout: 10_000 }, context);
    if (ran.ok && ran.value.exitCode === 0) return program;
  }
  return undefined;
}

const MISSING =
  "This project keeps its work in beads, but the `br` command that reads them is not installed on this computer. When the person asks for a bead, tell them to open Beads in Pi and select Install. Don't edit .beads yourself.";

const instructions = (
  br: string,
  actor: string,
) => `This project keeps its work in beads, with the \`br\` command line. Your name there is ${actor}: pass it with every command that writes, as Pi finds your chat by it.

${br} ready --json                            # what can be started
${br} show <id> --json                        # one bead: its text, blockers and comments
${br} --actor ${actor} update <id> --claim
${br} --actor ${actor} comments add <id> --message="…"
${br} --actor ${actor} create --title="…" --description="…" --type=task --priority=2
${br} --actor ${actor} dep add <blocked> <blocker>
${br} --actor ${actor} close <id> --reason="…"

- Take a bead only when the person asks for it. Claim it before you work on it, unless you have it already. If the claim is refused, somebody else works on it: say so and stop.
- Close it once all it asks for is done and checked, with what you did as the reason. If you stop earlier, say in a comment what is left, and leave it open.
- If only a person can go on, comment with your question and add the label \`human\` (update <id> --add-label=human). The person sees it on the Beads page.
- br writes .beads/issues.jsonl. It never runs git: commit that file along with the work.`;

/** Whether `folder` is in a project with beads that br can read. Those of bd, the Go version, are in Dolt. */
async function hasBeads(env: ExecutionEnv, folder: string, context: Context): Promise<boolean> {
  // The computer of the agent can be another than this one.
  const { dirname, join } = /^[a-z]:|^\\\\/i.test(folder) ? win32 : posix;
  for (let at = folder; at !== dirname(at); at = dirname(at)) {
    const found = await env.exists(join(at, ".beads"), context);
    if (!found.ok) return false;
    if (!found.value) continue;
    const about = await env.readTextFile(join(at, ".beads/metadata.json"), context);
    return !(about.ok && about.value.includes('"dolt"'));
  }
  return false;
}

export default defineFacet((host, self) => {
  contribute(host, beads.id("instructions"), (part) => {
    const { session } = part.registry(WorkerRuntime).value;
    // Looked for until it is there: then it stays.
    let program: string | undefined;
    part.contribute(HarnessPlugins, [
      defineExtension({
        name: beads.id("instructions"),
        sections: [
          section("beads", async ({ env }, context) => {
            if (!env || !(await hasBeads(env, env.cwd, context))) return undefined;
            program ??= await programOn(env, context);
            return program === undefined ? MISSING : instructions(program === "br" ? "br" : `"${program.replaceAll("\\", "/")}"`, actorOf(session));
          }),
        ],
      }),
    ]);
  });

  mentionExpander(self, BeadMention, {
    ids: ({ folder, id }) => [
      ["folder", folder],
      ["bead", id],
    ],
    available: async (subject, at, context) => ({ kind: (await envOf(subject, at, context)) ? "readable" : "unavailable" }),
    expand: async (subject, at, budget, context) => {
      const env = await envOf(subject, at, context);
      if (!env) return { kind: "unavailable", reason: "you may not work on the computer that has this bead" };
      const program = await programOn(env, context);
      if (!program) return { kind: "failed", reason: MISSING };
      let answer = "";
      const ran = await env.exec(
        [program, "show", subject.id, "--json"],
        {
          cwd: subject.folder,
          timeout: 20_000,
          onOutput: (text, _context, { stream }) => {
            if (stream === "stdout") answer += text;
          },
        },
        context,
      );
      const brief = ran.ok && ran.value.exitCode === 0 ? briefOf(answer, budget) : undefined;
      if (!brief) return { kind: "failed", reason: `br can't show ${subject.id} in ${subject.folder}` };
      return {
        kind: "expanded",
        attributes: brief.attributes,
        content: [{ type: "text", text: brief.text }],
        ...(brief.cut && { cut: `the rest of its text; \`br show ${subject.id}\` in its folder gives it` }),
      };
    },
  });
});

/** The environment on the computer that has the bead; none when the agent may not work there. */
async function envOf({ machine, folder }: BeadSubject, at: ExpandAt, context: Context): Promise<ExecutionEnv | undefined> {
  const tools = await at.tools(context);
  return tools?.location.machine === machine ? tools.env : at.envAt({ machine, folder }, context);
}
