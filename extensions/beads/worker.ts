import { posix, win32 } from "node:path";
import { type Context, contribute, defineFacet } from "@earendil-works/pi-roam/v1";
import { defineExtension, type ExecutionEnv, section, WorkerRuntime } from "@earendil-works/pi-roam/v1/worker";
import { HarnessPlugins } from "@earendil-works/pi-roam/v1/worker/harness";
import { type ExpandAt, mentionExpander } from "@earendil-works/pi-roam/v1/worker/mentions";
import { genuiExtension } from "../genui/contract.worker.ts";
import { Bead, BeadList, BeadPicker, BeadProgress, GUIDANCE } from "./card-parts.ts";
import { BeadMention, type BeadSubject } from "./mention.ts";
import { beads } from "./plugin.ts";
import { actorOf } from "./src/actor.ts";
import { briefOf } from "./src/brief.ts";

const PLACES = ["br", "~/.local/bin/br", "~/.local/bin/br.exe"];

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

const CHATS = { list: "pi__agent_to_agent__messages__list", answer: "pi__agent_to_agent__messages__answer" };

const MISSING =
  "This project tracks its work in beads, but the `br` command that reads them is not installed on this computer. If the person asks for a bead, tell them to open Beads in Pi and select Install. Don't edit .beads yourself.";

const instructions = (
  br: string,
  actor: string,
) => `This project tracks its work in beads. Read them with \`${br} list\` and \`${br} show <id>\`. Don't add --json: it prints every description. Pi knows your chat by its actor name, so start every command that writes with \`${br} --actor ${actor}\`. Below, … stands for this start.

1. For each request, find its bead with \`list\` before you read or change anything else, even if the person names none. Claim it at once, in a separate command: \`… update <id> --claim\`. Its card then shows people that you work on it. If there is no bead for the request, just do what was asked.
2. If the claim is refused because someone else has the bead, tell the person and stop. Join the bead only if they want that.
3. When everything the bead asks is done and checked, close it: \`… close <id> --reason="<what you did>"\`. If you stop earlier, write what is left: \`… comments add <id> --message="<what is left>"\`. If only a person can continue, add your question as a comment, then run \`… update <id> --add-label=human\`.
4. Commit .beads/issues.jsonl with the work.

To join a bead or put another chat on it: \`… update <id> --add-label=pi-<session id>\`. Add --status=in_progress unless the bead is blocked. --remove-label takes a chat off.
If the person asks which chats work on what, compare ${CHATS.list} and ${CHATS.answer} with the open beads. Put the chats that clearly match on each bead, and name the ones you doubt.`;

/** Whether br can read the beads of `folder`. It can't read those of bd, the Go version, which are in Dolt. */
async function hasBeads(env: ExecutionEnv, folder: string, context: Context): Promise<boolean> {
  // The agent can be on another computer, so take the path style from the folder.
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

const cardParts = genuiExtension({ title: "Beads", guidance: GUIDANCE }, (genui) => {
  for (const part of [Bead, BeadList, BeadProgress, BeadPicker]) genui.registerComponent(part as typeof Bead);
});

export default defineFacet((host, self) => {
  cardParts.setup(host, self);
  contribute(host, beads.id("instructions"), (part) => {
    const { session } = part.registry(WorkerRuntime).value;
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
      if (!env) return { kind: "unavailable", reason: "you have no access to the computer that has this bead" };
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
        ...(brief.cut && { cut: `the rest of its text. To read it, run \`br show ${subject.id}\` in its folder` }),
      };
    },
  });
});

async function envOf({ machine, folder }: BeadSubject, at: ExpandAt, context: Context): Promise<ExecutionEnv | undefined> {
  const tools = await at.tools(context);
  return tools?.location.machine === machine ? tools.env : at.envAt({ machine, folder }, context);
}
