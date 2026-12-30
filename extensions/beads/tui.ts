// Beads in `loom`: /beads lists them and starts a chat on one, /bead shows the one this chat works on.
import { isAbsolute, relative } from "node:path";
import type { ExtensionAPI, ExtensionContext, Theme } from "@earendil-works/pi-coding-agent";
import { type Ctx as Context, type Host, type PiRoamPrincipal, until } from "@earendil-works/pi-roam/v1";
import { type Component, Input, matchesKey, truncateToWidth, visibleWidth, wrapTextWithAnsi } from "@earendil-works/pi-tui";
import { type Bead, type BeadProject, Beads, type Detail } from "./contract.ts";
import { nameOf } from "./src/actor.ts";

type Roam = {
  readonly host: Host<PiRoamPrincipal>;
  readonly context: Context<PiRoamPrincipal>;
  readonly session?: string;
  /** Not there in a loom that is older than this plugin. */
  readonly open?: (session: string) => Promise<void>;
};
type Ctx = ExtensionContext & { readonly roam: Roam };
type Held = Awaited<ReturnType<typeof held>>;

const ROWS = 12;
const ORDER = ["you", "working", "ready", "blocked", "later"] as const;
const WORDS = { you: "needs you", working: "working", ready: "ready", blocked: "blocked", later: "later", done: "closed" } as const;

const held = ({ host, context }: Roam) => host.get(Beads, {}, context);

async function withBeads<T>(ctx: Ctx, use: (beads: Held) => Promise<T>): Promise<T> {
  const beads = await held(ctx.roam);
  try {
    return await use(beads);
  } finally {
    beads.release();
  }
}

/** The projects and beads as they are now. */
async function readNow(beads: Held, { context }: Roam) {
  const asked = Date.now();
  await beads.refresh({}, context);
  await until(beads.readAt, (at) => at >= asked, context);
  const [program, projects, all] = await Promise.all([
    until(beads.program, () => true, context),
    until(beads.projects, () => true, context),
    until(beads.beads, () => true, context),
  ]);
  if (program !== "ready") throw new Error("br is not installed. Open Beads in Pi Roam to install it.");
  return { projects, all };
}

const holds = (folder: string, cwd: string) => {
  const path = relative(folder, cwd);
  return !isAbsolute(path) && !/^\.\.($|[\\/])/.test(path);
};
const projectOf = (projects: readonly BeadProject[], cwd: string) =>
  projects.filter(({ folder }) => holds(folder, cwd)).sort((a, b) => b.folder.length - a.folder.length)[0];
const beadOfChat = (all: readonly Bead[], session: string | undefined) =>
  all.find((bead) => session && bead.sessions.includes(session) && bead.group !== "done");

export default function beadsInLoom(pi: ExtensionAPI) {
  const command = (name: string, description: string, act: (argument: string, ctx: Ctx) => Promise<void>) =>
    pi.registerCommand(name, {
      description,
      handler: async (argument, ctx) => {
        try {
          await act(argument.trim(), ctx as unknown as Ctx);
        } catch (error) {
          ctx.ui.notify(error instanceof Error ? error.message : String(error), "error");
        }
      },
    });
  command("beads", "List the beads and start a chat on one", listBeads);
  command("bead", "Show the bead of this chat, or the one you name", showOne);

  const status = async (_event: unknown, context: ExtensionContext) => {
    const ctx = context as Ctx;
    // Only a chat has a bead. Without br, or without an answer, there is nothing to say here.
    const bead = ctx.roam.session
      ? await withBeads(ctx, async (beads) => beadOfChat((await readNow(beads, ctx.roam)).all, ctx.roam.session)).catch(() => undefined)
      : undefined;
    ctx.ui.setStatus("beads", bead && `◆ ${bead.id} ${truncateToWidth(bead.title, 40, "…")}`);
  };
  pi.on("session_start", (event, ctx) => void status(event, ctx).catch(() => {}));
  pi.on("agent_settled", (event, ctx) => void status(event, ctx).catch(() => {}));
}

async function listBeads(typed: string, ctx: Ctx) {
  await withBeads(ctx, async (beads) => {
    const { projects, all } = await readNow(beads, ctx.roam);
    const project = projectOf(projects, ctx.cwd);
    if (project && !project.hasBeads) throw new Error(`${project.name} has no beads yet. Open Beads in Pi Roam to set them up.`);
    const chosen = await ctx.ui.custom<Bead | string | undefined>(
      (tui, theme, _keys, done) => new Picker(all, projects, project, typed, theme, () => tui.requestRender(), done),
    );
    if (chosen === undefined) return;
    if (typeof chosen === "string") {
      if (!project) return;
      const { id } = await beads.create({ project: project.folder, title: chosen, description: "", type: "task", priority: 2 }, ctx.roam.context);
      return ctx.ui.notify(`Added ${id}. /beads starts a chat on it.`);
    }
    const [chat] = chosen.sessions;
    if (chat !== undefined && chosen.group !== "done") return openChat(chat, ctx);
    if (chosen.group !== "ready") return showDetail(chosen, beads, ctx);
    const { session } = await beads.start({ project: chosen.project, id: chosen.id, session: null }, ctx.roam.context);
    await openChat(session, ctx);
  });
}

async function openChat(session: string, { roam, ui }: Ctx) {
  if (roam.open) await roam.open(session);
  else ui.notify("The chat works on it now. /resume opens it.");
}

async function showOne(id: string, ctx: Ctx) {
  await withBeads(ctx, async (beads) => {
    const { all, projects } = await readNow(beads, ctx.roam);
    const here = projectOf(projects, ctx.cwd)?.folder;
    const named = all.filter((bead) => bead.id === id);
    const bead = id === "" ? beadOfChat(all, ctx.roam.session) : (named.find(({ project }) => project === here) ?? named[0]);
    if (!bead) throw new Error(id === "" ? "This chat works on no bead. /beads lists them." : `There is no bead ${id}.`);
    await showDetail(bead, beads, ctx);
  });
}

async function showDetail(bead: Bead, beads: Held, ctx: Ctx) {
  const detail = await beads.show({ project: bead.project, id: bead.id }, ctx.roam.context);
  await ctx.ui.custom<undefined>((tui, theme, _keys, done) => new Reader(bead, detail, theme, () => tui.requestRender(), done));
}

/** A list that what you type makes shorter. Answers a bead, or the title of a new one. */
class Picker implements Component {
  readonly #input = new Input();
  readonly #names: ReadonlyMap<string, string>;
  #everywhere: boolean;
  #at = 0;

  constructor(
    readonly all: readonly Bead[],
    projects: readonly BeadProject[],
    readonly project: BeadProject | undefined,
    typed: string,
    readonly theme: Theme,
    readonly changed: () => void,
    readonly done: (chosen: Bead | string | undefined) => void,
  ) {
    this.#names = new Map(projects.map(({ folder, name }) => [folder, name]));
    this.#everywhere = project === undefined;
    this.#input.setValue(typed);
    this.#input.focused = true;
  }

  /** The beads that match, then the offer to add what was typed. */
  #rows(): (Bead | string)[] {
    const typed = this.#input.getValue().trim();
    const words = typed.toLowerCase().split(/\s+/);
    const found = ORDER.flatMap((group) => this.all.filter((bead) => bead.group === group)).filter((bead) => {
      const text = `${bead.id} ${bead.title} ${bead.type} p${bead.priority} ${bead.labels.join(" ")}`.toLowerCase();
      return (this.#everywhere || bead.project === this.project?.folder) && words.every((word) => text.includes(word));
    });
    return typed !== "" && this.project ? [...found, typed] : found;
  }

  handleInput(data: string) {
    const rows = this.#rows();
    const at = Math.min(this.#at, rows.length - 1);
    if (matchesKey(data, "escape") || matchesKey(data, "ctrl+c")) return this.done(undefined);
    if (matchesKey(data, "enter")) return rows.length > 0 ? this.done(rows[at]) : undefined;
    if (matchesKey(data, "up")) this.#at = Math.max(0, at - 1);
    else if (matchesKey(data, "down")) this.#at = Math.min(rows.length - 1, at + 1);
    else if (matchesKey(data, "tab") && this.project) this.#everywhere = !this.#everywhere;
    else {
      this.#input.handleInput(data);
      this.#at = 0;
    }
    this.changed();
  }

  render(width: number): string[] {
    const { theme } = this;
    const rows = this.#rows();
    const at = Math.max(0, Math.min(this.#at, rows.length - 1));
    const from = Math.max(0, Math.min(at - Math.floor(ROWS / 2), rows.length - ROWS));
    const where = this.#everywhere ? "all projects" : (this.project?.name ?? "");
    const lines = rows.slice(from, from + ROWS).map((row, n) => {
      const chosen = from + n === at;
      const mark = chosen ? theme.fg("accent", "› ") : "  ";
      if (typeof row === "string") return truncateToWidth(`${mark}${theme.fg("muted", "+ New bead:")} ${row}`, width, "…");
      const state = row.group === "blocked" && row.blockedBy.length > 0 ? `waits for ${row.blockedBy.join(", ")}` : WORDS[row.group];
      const name = this.#everywhere ? `${this.#names.get(row.project)} · ` : "";
      const end = theme.fg(row.group === "you" ? "warning" : "muted", truncateToWidth(`${name}${state}`, Math.floor(width / 3), "…"));
      const room = width - visibleWidth(end) - 1;
      const start = truncateToWidth(`${mark}${theme.fg("muted", `P${row.priority}`)} ${chosen ? theme.bold(row.title) : row.title}`, room, "…");
      return `${start}${" ".repeat(Math.max(1, room - visibleWidth(start) + 1))}${end}`;
    });
    const chosen = rows[at];
    const enter =
      chosen === undefined
        ? ""
        : typeof chosen === "string"
          ? "enter add"
          : chosen.sessions.length > 0 && chosen.group !== "done"
            ? "enter open chat"
            : chosen.group === "ready"
              ? "enter start"
              : "enter read";
    const help = [enter, this.project ? `tab ${this.#everywhere ? "this project" : "all projects"}` : "", "esc close"].filter(Boolean).join(" · ");
    return [
      truncateToWidth(`${theme.bold("Beads")} ${theme.fg("muted", where)}`, width),
      ...this.#input.render(width),
      ...(lines.length > 0 ? lines : [theme.fg("muted", "  No beads")]),
      theme.fg("dim", truncateToWidth(rows.length > ROWS ? `${at + 1}/${rows.length} · ${help}` : help, width)),
    ];
  }

  invalidate() {
    this.#input.invalidate();
  }
}

/** All of one bead, to read. */
class Reader implements Component {
  #from = 0;
  #most = 0;

  constructor(
    readonly bead: Bead,
    readonly detail: Detail,
    readonly theme: Theme,
    readonly changed: () => void,
    readonly done: (nothing: undefined) => void,
  ) {}

  handleInput(data: string) {
    if (matchesKey(data, "escape") || matchesKey(data, "enter") || matchesKey(data, "ctrl+c")) return this.done(undefined);
    if (matchesKey(data, "up")) this.#from = Math.max(0, this.#from - 1);
    if (matchesKey(data, "down")) this.#from = Math.min(this.#most, this.#from + 1);
    this.changed();
  }

  render(width: number): string[] {
    const { bead, detail, theme } = this;
    const part = (title: string, text: string) => (text === "" ? [] : ["", theme.bold(title), text]);
    const text = [
      ...part("Description", detail.description),
      ...part("Done when", detail.acceptance),
      ...part("Waits for", detail.blockers.map(({ id, title }) => `${id} ${title}`).join("\n")),
      ...part("Design", detail.design),
      ...part("Notes", detail.notes),
      ...part("Comments", detail.comments.map(({ author, text }) => `${nameOf(author)}: ${text}`).join("\n\n")),
    ].join("\n");
    const lines = wrapTextWithAnsi(text, width);
    const room = ROWS + 6;
    this.#most = Math.max(0, lines.length - room);
    return [
      ...wrapTextWithAnsi(theme.bold(bead.title), width),
      theme.fg("muted", truncateToWidth(`${bead.id} · P${bead.priority} · ${bead.type} · ${WORDS[bead.group]}`, width)),
      ...lines.slice(this.#from, this.#from + room),
      theme.fg("dim", this.#most > 0 ? "↑↓ scroll · esc close" : "esc close"),
    ];
  }

  invalidate() {}
}
