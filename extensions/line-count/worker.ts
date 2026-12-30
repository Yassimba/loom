import { arr, BACKGROUND_CONTEXT, bool, contribute, defineFacet, described, int, obj, opt, str, union } from "@earendil-works/pi-roam/v1";
import { defineExtension } from "@earendil-works/pi-roam/v1/worker";
import { answered, defineTool, HarnessPlugins } from "@earendil-works/pi-roam/v1/worker/harness";
import { lineCount as plugin } from "./plugin.ts";
import type { Run } from "./src/tokei.ts";
import { countLines, DESCRIPTION, INSTRUCTION, PARAMETERS, TOOL } from "./src/tool.ts";

const COUNTS = { lines: int(), code: int(), comments: int(), blanks: int() };
const CHANGE = { added: int(), removed: int(), net: obj(COUNTS) };
const UNCOUNTED = opt(obj({ files: int(), kinds: arr(obj({ kind: str(), files: int() })) }));

const count = defineTool({
  name: TOOL,
  // Offered to the model itself: the instruction names it, so it must be in sight.
  direct: true,
  description: DESCRIPTION,
  parameters: obj({
    paths: opt(described(arr(str({ min: 1 })), PARAMETERS.paths)),
    exclude: opt(described(arr(str({ min: 1 })), PARAMETERS.exclude)),
    since: opt(described(str({ min: 1 }), PARAMETERS.since)),
    detailed: opt(described(bool(), PARAMETERS.detailed)),
  }),
  structuredOutputSchema: union([
    obj({
      paths: arr(str()),
      total: obj({ files: int(), ...COUNTS }),
      own: opt(obj({ files: int(), ...COUNTS })),
      vendored_or_generated: opt(obj({ files: int(), ...COUNTS })),
      languages: arr(obj({ language: str(), files: int(), ...COUNTS })),
      folders: opt(arr(obj({ folder: str(), files: int(), ...COUNTS }))),
      largest: opt(arr(obj({ file: str(), ...COUNTS }))),
      uncounted: UNCOUNTED,
    }),
    obj({
      since: str(),
      paths: arr(str()),
      total: obj({ files: int(), ...CHANGE }),
      own: opt(obj({ files: int(), ...CHANGE })),
      vendored_or_generated: opt(obj({ files: int(), ...CHANGE })),
      languages: arr(obj({ language: str(), files: int(), ...CHANGE })),
      folders: opt(arr(obj({ folder: str(), files: int(), ...CHANGE }))),
      largest: opt(arr(obj({ file: str(), ...CHANGE }))),
      uncounted: UNCOUNTED,
    }),
  ]),
  replay: "safe",
  execute: async (request, { env }, context) => {
    if (!env) throw new Error("no_machine: This session works on no machine. Ask the person to pick a project or folder for it.");
    const run: Run = async (command) => {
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
    const machine = {
      run,
      tempDir: async () => {
        const made = await env.createTempDir("count-lines-", context);
        if (!made.ok) throw made.error;
        return made.value;
      },
      remove: async (folder: string) => {
        // Also after a Stop, which ends `context`.
        for (let tries = 0; tries < 5; tries++) {
          if ((await env.remove(folder, { recursive: true, force: true }, BACKGROUND_CONTEXT)).ok) return;
          await new Promise((done) => setTimeout(done, 100));
        }
      },
    };
    return answered(await countLines(request, machine));
  },
});

export default defineFacet((host) => {
  contribute(host, plugin.id("tool"), (self) => {
    self.contribute(HarnessPlugins, [
      defineExtension({ name: plugin.id("tool"), tools: [count], sections: [{ key: "line-count", render: () => INSTRUCTION }] }),
    ]);
  });
});
