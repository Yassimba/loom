import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type ExtensionAPI, getAgentDir, getSettingsListTheme, type McpServerConfig } from "@earendil-works/pi-coding-agent";
import { SettingsList } from "@earendil-works/pi-tui";
import mcp from "../.mcp.json" with { type: "json" };
import { runHooks } from "./hooks";
import { roles, skillDirs } from "./roles";

const rolesFile = join(getAgentDir(), "loom-roles.json");
const savedRoles = (): string[] => (existsSync(rolesFile) ? JSON.parse(readFileSync(rolesFile, "utf8")) : []);

export default function (pi: ExtensionAPI) {
  for (const [name, config] of Object.entries(mcp.mcpServers)) pi.registerMcpServer(name, config as McpServerConfig);
  let hookContext = "";
  pi.on("session_start", async (_event, ctx) => {
    // Pi has no subagent event, so a session without UI counts as a subagent. Print and JSON mode do too.
    hookContext = await runHooks(ctx.hasUI ? "SessionStart" : "SubagentStart");
  });
  pi.on("before_agent_start", (event) => {
    if (hookContext) event.systemPromptOptions.sections.loom = hookContext;
  });
  pi.on("resources_discover", () => ({ skillPaths: skillDirs(savedRoles()) }));
  pi.registerCommand("roles", {
    description: "Pick which Loom roles are on",
    handler: async (_args, ctx) => {
      const on = new Set(savedRoles());
      await ctx.ui.custom<void>((tui, theme, _keys, done) => {
        const items = roles.map((role) => ({
          id: role.name,
          label: role.name,
          description: role.description,
          currentValue: on.has(role.name) ? "on" : "off",
          values: ["on", "off"],
        }));
        const list = new SettingsList(items, roles.length + 2, getSettingsListTheme(), (id, value) => (value === "on" ? on.add(id) : on.delete(id)), done);
        return {
          render: (width: number) => [
            theme.fg("accent", theme.bold("Loom roles")),
            theme.fg("dim", "None on means all skills on. Escape saves."),
            "",
            ...list.render(width),
          ],
          invalidate: () => list.invalidate(),
          handleInput(data: string) {
            list.handleInput(data);
            tui.requestRender();
          },
        };
      });
      writeFileSync(rolesFile, JSON.stringify([...on]));
      await ctx.reload();
    },
  });
}
