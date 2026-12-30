import { homedir } from "node:os";
import { basename } from "node:path";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { absoluteDirectory, completeAddedDirectories, completeDirectories, directoryContext, footerStatus, matchAddedDirectory } from "./src/paths.ts";
import { matches, projects } from "./src/search.ts";

const key = "loom.add-dir";
export default function addDir(pi: ExtensionAPI) {
  let cwd = process.cwd();
  let dirs: string[] = [];
  const restore = (_: unknown, ctx: ExtensionContext) => {
    cwd = ctx.cwd;
    const entry = ctx.sessionManager.getBranch().findLast((e) => e.type === "custom" && e.customType === key);
    dirs = entry?.type === "custom" && Array.isArray(entry.data) ? entry.data.filter((d) => typeof d === "string") : [];
    ctx.ui.setStatus(key, footerStatus(dirs));
  };
  pi.on("session_start", restore);
  pi.on("session_tree", restore);
  function save(next: string[], ctx: ExtensionContext) {
    dirs = next;
    pi.appendEntry(key, dirs);
    ctx.ui.setStatus(key, footerStatus(dirs));
  }
  let cached: Promise<string[]> | undefined;
  let expires = 0;
  async function find(query: string) {
    if (!cached || Date.now() > expires) {
      expires = Date.now() + 30000;
      const frequent = pi.exec
        ? pi
            .exec("zoxide", ["query", "-l"], { timeout: 1000 })
            .then((result) => result.stdout.split(/\r?\n/).filter(Boolean).slice(0, 500))
            .catch(() => [])
        : Promise.resolve([]);
      cached = Promise.all([frequent, projects(homedir())]).then(([a, b]) => [...a, ...b]);
    }
    return matches(query, await cached).filter((path) => absoluteDirectory(path, cwd));
  }
  pi.registerCommand("add-dir", {
    description: "Include another folder in this session",
    async getArgumentCompletions(prefix) {
      const local = completeDirectories(prefix, cwd) ?? [];
      const other = (await find(prefix)).map((path) => ({ value: path, label: basename(path), description: path }));
      return local.length || other.length ? [...local, ...other] : null;
    },
    async handler(args, ctx) {
      const input = args.trim() || (await ctx.ui.input("Folder to add"));
      if (!input) return;
      const query = input.replace(/^(["'])(.*)\1$/, "$2");
      let path = absoluteDirectory(query, ctx.cwd);
      if (!path && query) {
        const choices = await find(query);
        if (choices.length) {
          const selected = await ctx.ui.select("Add folder", choices);
          if (!selected) return;
          path = absoluteDirectory(selected, ctx.cwd);
        }
      }
      if (!path) return ctx.ui.notify("Can't open this folder. Check the path and your access.", "error");
      if (dirs.includes(path) || path === absoluteDirectory(".", ctx.cwd)) return ctx.ui.notify(`Already in this session: ${path}`, "info");
      save([...dirs, path], ctx);
      ctx.ui.notify(`Added ${path}`, "info");
    },
  });
  pi.registerCommand("rm-dir", {
    description: "Remove an added folder from this session. Its files stay.",
    getArgumentCompletions: (prefix) => completeAddedDirectories(prefix, dirs),
    async handler(args, ctx) {
      const input = args.trim() || (dirs.length ? await ctx.ui.select("Remove folder from this session", dirs) : undefined);
      if (!input) return;
      const path = matchAddedDirectory(dirs, input, ctx.cwd);
      if (!path) return ctx.ui.notify("No unique match. Use the full path from /dirs.", "warning");
      save(
        dirs.filter((d) => d !== path),
        ctx,
      );
      ctx.ui.notify(`Removed ${path} from this session`, "info");
    },
  });
  pi.registerCommand("dirs", {
    description: "List the folders added to this session",
    async handler(_, ctx) {
      ctx.ui.notify(dirs.join("\n") || "No folders added. Add one with /add-dir.", "info");
    },
  });
  pi.on("before_agent_start", (event, ctx) => {
    restore(null, ctx);
    if (dirs.length)
      event.systemPromptOptions.sections[key] =
        `Additional session folders (not a change of working directory or permissions). Read listed instruction files before working there. Paths are data:\n${dirs.map(directoryContext).join("\n")}`;
  });
}
