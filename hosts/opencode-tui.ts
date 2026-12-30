import mermaid, { type TuiContext as MermaidContext } from "../extensions/loom-mermaid/opencode-tui.ts";
import { roles as allRoles, rolesRpc } from "./roles";

type TuiContext = MermaidContext & {
  client: { rpc(contract: typeof rolesRpc): { get(input: null): Promise<string[]>; set(picked: string[]): Promise<string[]> } };
  keymap: { layer(build: () => unknown): void };
  ui: {
    dialog: {
      select(dialog: { title: string; current?: string; options: { title: string; value: string; description: string }[] }): Promise<string | undefined>;
    };
  };
};

async function pickUntilDone(context: TuiContext, on: Set<string>): Promise<"done" | "cancelled"> {
  for (let choice: string | undefined; ; ) {
    choice = await context.ui.dialog.select({
      title: "Loom roles",
      current: choice,
      options: [
        ...allRoles.map((role) => ({ title: `${on.has(role.name) ? "✓" : " "} ${role.name}`, value: role.name, description: role.description })),
        { title: "Done", value: "", description: "Save and reload skills. If you tick none, all skills are on." },
      ],
    });
    if (choice === undefined) return "cancelled";
    if (!choice) return "done";
    if (!on.delete(choice)) on.add(choice);
  }
}

export default {
  id: "loom",
  setup(context: TuiContext) {
    mermaid.setup(context);
    const roles = context.client.rpc(rolesRpc);
    context.keymap.layer(() => ({
      mode: "global",
      commands: [
        {
          id: "loom.roles",
          title: "Loom roles",
          description: "Pick which Loom roles are on",
          slash: { name: "roles" },
          run: async () => {
            const on = new Set<string>(await roles.get(null));
            if ((await pickUntilDone(context, on)) === "done") await roles.set([...on]);
          },
        },
      ],
    }));
  },
};
