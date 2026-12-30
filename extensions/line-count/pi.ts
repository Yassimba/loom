import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import type { Run } from "./src/tokei.ts";
import { countLines, DESCRIPTION, INSTRUCTION, PARAMETERS, TOOL } from "./src/tool.ts";

export default function lineCount(pi: ExtensionAPI) {
  pi.registerTool({
    name: TOOL,
    label: "Count lines",
    description: DESCRIPTION,
    promptSnippet: "Count lines of code with tokei",
    promptGuidelines: [INSTRUCTION],
    parameters: Type.Object({
      paths: Type.Optional(Type.Array(Type.String({ minLength: 1 }), { description: PARAMETERS.paths })),
      exclude: Type.Optional(Type.Array(Type.String({ minLength: 1 }), { description: PARAMETERS.exclude })),
      since: Type.Optional(Type.String({ minLength: 1, description: PARAMETERS.since })),
      detailed: Type.Optional(Type.Boolean({ description: PARAMETERS.detailed })),
    }),
    async execute(_id, request, signal, _onUpdate, ctx) {
      const run: Run = ([program = "", ...rest]) => pi.exec(program, rest, { signal, cwd: ctx.cwd });
      const machine = {
        run,
        tempDir: () => mkdtemp(join(tmpdir(), "count-lines-")),
        remove: (folder: string) => rm(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }).catch(() => {}),
      };
      const counted = await countLines(request, machine);
      return { content: [{ type: "text", text: JSON.stringify(counted) }], details: counted };
    },
  });
}
