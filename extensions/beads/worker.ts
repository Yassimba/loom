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

/** The tools that tell an agent of the other chats. */
const CHATS = { list: "pi__agent_to_agent__messages__list", answer: "pi__agent_to_agent__messages__answer" };

const MISSING =
  "This project keeps its work in beads, but the `br` command that reads them is not installed on this computer. When the person asks for a bead, tell them to open Beads in Pi and select Install. Don't edit .beads yourself.";

const instructions = (
  br: string,
  actor: string,
) => `This project keeps its work in beads. Read them with \`${br} list\` and \`${br} show <id>\`, without --json: that prints every description. Pi knows your chat by its actor name, so begin every write, where … stands below, with \`${br} --actor ${actor}\`.

1. Find the bead of each request with \`list\` before you read or change anything else, also when the person names none. Claim it at once, in a command of its own: \`… update <id> --claim\`. Its card then shows people that you are on it now. Without a bead, just do what was asked.
2. Refused, as another has it: tell the person and stop. Join it when they want that.
3. Everything it asks is done and checked: \`… close <id> --reason="<what you did>"\`. You stop earlier: \`… comments add <id> --message="<what is left>"\`. Only a person can go on: comment your question, then \`… update <id> --add-label=human\`.
4. Commit .beads/issues.jsonl with the work.

Join a bead, or put another chat on it: \`… update <id> --add-label=pi-<session id>\`, with --status=in_progress unless it is blocked. --remove-label takes it off.
Asked which chats work on what: compare ${CHATS.list} and ${CHATS.answer} with the open beads, put on each bead the chats that clearly match, and name the ones you doubt.`;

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
