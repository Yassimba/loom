import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import mcp from "../.mcp.json" with { type: "json" };
import mermaid, { type ServerContext as MermaidContext } from "../extensions/loom-mermaid/opencode.ts";
import { root, runHooks } from "./hooks";
import { rolesRpc, skillDirs } from "./roles";

function readFrontmatter(path: string) {
  const [, front = "", body = ""] = readFileSync(path, "utf8").match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/) ?? [];
  const field = (key: string) => front.match(new RegExp(`^${key}:\\s*(.*)$`, "m"))?.[1]?.trim() ?? "";
  return { name: field("name"), description: field("description"), path, body: body.trim() };
}

type McpServer = { url?: string; headers?: Record<string, string>; command?: string; args?: string[]; env?: Record<string, string> };
type Config1 = { skills?: { paths?: string[] }; agent?: Record<string, unknown>; mcp?: Record<string, unknown> };
type Transform<Editor> = { transform(edit: (editor: Editor) => void): Promise<void> };
type Context2 = MermaidContext & {
  storage: { get(key: string): Promise<string[] | undefined>; set(key: string, value: string[]): Promise<void> };
  rpc: { register(contract: typeof rolesRpc, methods: { get(): Promise<string[]>; set(picked: string[]): Promise<string[]> }): Promise<void> };
  skill: Transform<{ add(skill: { id: string; name: string; description: string; path: string; content: string }): void }> & { reload(): Promise<void> };
  agent: Transform<{ update(name: string, change: (agent: object) => object): void }>;
  mcp: Transform<{ set(name: string, server: unknown): void }>;
  event: { subscribe(options: { signal: AbortSignal; types: string[] }): AsyncIterable<{ location: { directory: string } }> };
  location: { directory: string };
};

const agents = readdirSync(join(root, "agents"))
  .filter((file) => file.endsWith(".md"))
  .map((file) => readFrontmatter(join(root, "agents", file)));

const openCodeMcpServers = Object.fromEntries(
  Object.entries<McpServer>(mcp.mcpServers).map(([name, s]) => [
    name,
    s.url
      ? { type: "remote", url: s.url, ...(s.headers && { headers: s.headers }) }
      : { type: "local", command: [s.command, ...(s.args ?? [])], ...(s.env && { environment: s.env }) },
  ]),
);

const openCode1 = async (_input: unknown, options?: { roles?: string[] }) => ({
  config: async (config: Config1) => {
    config.skills ??= {};
    config.skills.paths ??= [];
    config.skills.paths.push(...skillDirs(options?.roles));
    config.agent ??= {};
    for (const a of agents) config.agent[a.name] ??= { mode: "subagent", description: a.description, prompt: a.body };
    config.mcp = { ...openCodeMcpServers, ...config.mcp };
  },
  event: async ({ event }: { event: { type: string } }) => {
    if (event.type === "session.created") runHooks("SessionStart");
  },
});

async function openCode2(ctx: Context2) {
  await mermaid.setup(ctx);
  let roles = (await ctx.storage.get("roles")) ?? [];
  await ctx.rpc.register(rolesRpc, {
    get: async () => roles,
    set: async (picked) => {
      roles = picked;
      await ctx.storage.set("roles", roles);
      await ctx.skill.reload();
      return roles;
    },
  });
  await ctx.skill.transform((editor) => {
    for (const dir of skillDirs(roles)) {
      const { name, description, path, body } = readFrontmatter(join(dir, "SKILL.md"));
      editor.add({ id: name, name, description, path, content: body });
    }
  });
  await ctx.agent.transform((editor) => {
    for (const a of agents) editor.update(a.name, (agent) => Object.assign(agent, { mode: "subagent", description: a.description, system: a.body }));
  });
  await ctx.mcp.transform((editor) => {
    for (const [name, server] of Object.entries(openCodeMcpServers)) editor.set(name, server);
  });

  const isThisFolder = (event: { location: { directory: string } }) => event.location.directory === ctx.location.directory;
  const controller = new AbortController();
  void (async () => {
    for await (const event of ctx.event.subscribe({ signal: controller.signal, types: ["session.created"] })) if (isThisFolder(event)) runHooks("SessionStart");
  })();
  return () => controller.abort();
}

export default { id: "loom", server: openCode1, setup: openCode2 };
