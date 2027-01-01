import { BACKGROUND_CONTEXT, type Context, contribute, defineFacet, described, obj, opt, PluginError } from "@earendil-works/pi-roam/v1";
import { type ConversationKey, conversationKey } from "@earendil-works/pi-roam/v1/harness";
import { admitBySessionAccess, defineExtension, type ExecutionEnv, GenerationTask, hook, section, WorkerRuntime } from "@earendil-works/pi-roam/v1/worker";
import { MachineUploads } from "@earendil-works/pi-roam/v1/worker/environments";
import { answered, defineTool, HarnessPlugins, SessionHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { genuiExtension } from "../genui/contract.worker.ts";
import { GUIDANCE, Projection, ProjectionList, ProjectionTabs } from "./card-parts.ts";
import { type Drawn, Helper, Id, type List, Revision } from "./own.ts";
import { projections } from "./plugin.ts";
import { describeDrawing, drawAhead, drawPage, listDrawings } from "./src/drawings.ts";
import { findProgram, install, type Ran, type Run, runIn, VERSION } from "./src/program.ts";

const cards = genuiExtension({ title: "Projections", guidance: GUIDANCE }, (genui) => {
  genui.registerComponent(Projection);
  genui.registerComponent(ProjectionList);
  genui.registerComponent(ProjectionTabs);
});

const refused = (name: string, message: string) => new PluginError(projections.id(name), message);
const orRefused = <T>(asked: Promise<T>): Promise<T> =>
  asked.catch((error: unknown) => {
    throw error instanceof PluginError ? error : refused("failed", error instanceof Error ? error.message : String(error));
  });

const tool = defineTool({
  name: "projections",
  direct: true,
  description:
    "Drawings of the systems in this repository (packages, CI jobs, database, API). {} lists them. With an `id`: what that drawing holds, or with `before` what changed, as text. To show one, put a Projection in a card, or a ProjectionTabs for more than one.",
  parameters: obj({
    id: opt(Id),
    before: opt(described(Revision, "commit, tag or branch to compare with")),
    after: opt(described(Revision, "default: the files as they are now")),
  }),
  replay: "safe",
  execute: async ({ id, before, after }, { env }, context) => {
    if (!env) throw new Error("no_machine: This session has no machine. Ask the person to pick a project or folder for it.");
    const run = runIn(env, context);
    const found = await findProgram(run);
    if (!("program" in found))
      throw new Error(
        `no_program: Projections ${VERSION} or newer is not installed. The pane Projections, or a ProjectionList in a card, offers it to the person.`,
      );
    if (id === undefined) {
      const list = await listDrawings(run, found.program);
      if (!list) throw new Error("no_repository: This folder is not in a git repository.");
      const lines = list.drawings.map(
        ({ id, title, about, runsCode, problem }) =>
          `${id}: ${title}${about && `. ${about}`}${runsCode ? " (runs the repository's code: the person must press Run in the card)" : ""}${problem ? ` (can't be drawn yet: ${problem})` : ""}`,
      );
      return answered(lines.join("\n") || "Projections finds nothing to draw here.");
    }
    const printed = await describeDrawing(run, found.program, { id, before, after });
    if (printed.kind === "printed") return answered(printed.text);
    return answered(
      "This drawing runs the repository's code, so only the person can start it: put it in a card, where they can press Run. You can't read what it holds.",
    );
  },
});

export default defineFacet((host, self) => {
  cards.setup(host, self);
  contribute(host, projections.id("tool"), (part) => {
    const harness = part.registry(SessionHarness);
    const ahead = new Map<string, "drawing" | "done">();
    /** Nobody waits for this, and it changes nothing if it fails: opening the drawing then says why. */
    const beReady = async (env: ExecutionEnv) => {
      const run = runIn(env, BACKGROUND_CONTEXT);
      const found = await findProgram(run);
      if ("program" in found) await drawAhead(run, found.program);
    };
    const start = (env: ExecutionEnv) => {
      if (ahead.get(env.cwd) === "drawing") return;
      ahead.set(env.cwd, "drawing");
      void beReady(env)
        .catch(() => undefined)
        .finally(() => ahead.set(env.cwd, "done"));
    };
    const afterRun = hook(GenerationTask, {
      onRunEnd: async (_end, { conversationId }) => {
        const at = await harness.value?.location(conversationKey(conversationId), BACKGROUND_CONTEXT);
        const env = at && (await harness.value?.env(at, BACKGROUND_CONTEXT));
        if (env) start(env);
      },
    });
    // It adds no text. It is the first moment of a chat that has its folder.
    const atStart = section("projections", ({ env }) => {
      if (env && !ahead.has(env.cwd)) start(env);
      return undefined;
    });
    part.contribute(HarnessPlugins, [defineExtension({ name: projections.id("tool"), tools: [tool], hooks: [afterRun], sections: [atStart] })]);
  });
  host.serve(
    Helper,
    (_params, _principal, _admitted, part) => {
      const harness = part.registry(SessionHarness);
      const uploads = part.registry(MachineUploads);
      const runtime = part.registry(WorkerRuntime);
      const placeOf = async (conversation: ConversationKey, context: Context) => {
        const open = harness.value;
        if (!open) throw refused("starting", "This chat is still starting. Try again.");
        await open.ready(context);
        const at = await open.location(conversation, context);
        const env = at && (await open.env(at, context));
        if (!at || !env) throw refused("no-folder", "This chat doesn't work in a folder.");
        return { at, env };
      };
      const folderFor = async (env: ExecutionEnv, context: Context) => {
        const folder = await env.joinPath([await uploads.value.folder(env, context), runtime.value.session, "projections"], context);
        if (!folder.ok) throw folder.error;
        return folder.value;
      };
      /** Two cards, or a page that loads again, wait for the same drawing. */
      const drawing = new Map<string, Promise<Drawn>>();
      /** The same for a command: all tabs of a card start by asking for the same things. */
      const running = new Map<string, Promise<Ran>>();
      const sharing =
        (conversation: ConversationKey, run: Run): Run =>
        (command) => {
          const key = JSON.stringify([conversation, command]);
          const started = running.get(key) ?? run(command).finally(() => running.delete(key));
          running.set(key, started);
          return started;
        };
      /** Looking for the program takes longer than showing a drawing that is there. */
      const programs = new Map<string, string>();
      const programFor = async (machine: string, run: Run) => {
        const program = programs.get(machine);
        if (program && (await run(["test", "-x", program])).code === 0) return { program };
        const found = await findProgram(run);
        if ("program" in found) programs.set(machine, found.program);
        return found;
      };
      return {
        list: ({ conversation, old }, context): Promise<List> =>
          orRefused(
            (async () => {
              const { at, env } = await placeOf(conversation, context);
              const run = runIn(env, context);
              const found = await programFor(at.machine, run);
              if (!("program" in found)) return { kind: "noProgram", ...found };
              const list = await listDrawings(run, found.program, old);
              return list ? { kind: "list", ...list } : { kind: "noRepository" };
            })(),
          ),
        draw: ({ conversation, ...what }, context): Promise<Drawn> => {
          const key = JSON.stringify([conversation, what]);
          const known = drawing.get(key);
          if (known) return known;
          const draw = async (): Promise<Drawn> => {
            const { at, env } = await placeOf(conversation, context);
            // Whoever asked first may leave while others wait for it.
            const run = sharing(conversation, runIn(env, BACKGROUND_CONTEXT));
            const found = await programFor(at.machine, run);
            if (!("program" in found)) return { kind: "noProgram", ...found };
            const drawn = await drawPage(run, found.program, { ...what, folder: await folderFor(env, BACKGROUND_CONTEXT) });
            return drawn.kind === "drawn" ? { ...drawn, machine: at.machine } : drawn;
          };
          const started = orRefused(draw()).finally(() => drawing.delete(key));
          drawing.set(key, started);
          return started;
        },
        install: ({ conversation }, context) =>
          orRefused(
            (async () => {
              const { env } = await placeOf(conversation, context);
              await install(runIn(env, BACKGROUND_CONTEXT));
              return {};
            })(),
          ),
      };
    },
    { admit: admitBySessionAccess(Helper) },
  );
});
