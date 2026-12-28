import { GUIDANCE } from "./src/shared.ts";

type Request = { system: { type: "text"; text: string }[] };
export type ServerContext = { session: { hook(name: "context", change: (request: Request) => void): Promise<unknown> } };

export default {
  id: "loom-mermaid",
  async setup(context: ServerContext) {
    await context.session.hook("context", ({ system }) => {
      system.push({ type: "text", text: GUIDANCE });
    });
  },
};
