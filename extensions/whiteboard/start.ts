import {
  type Ctx,
  forbidden,
  idOf,
  isChordError,
  type PiRoamPrincipal,
  type SessionId,
  sessionOf,
  ThingsList,
  until,
  uuidv7,
  Workspace,
  type WorkspaceId,
  withTicks,
} from "@earendil-works/pi-roam/v1";
import { AgentConversation, AgentKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import type { Planned } from "./contract.ts";
import { messages } from "./messages.ts";
import { assigned, type Element, shown, type Work } from "./src/elements.ts";

const SEND = "tools.pi__agent_to_agent__messages__send";
const NAME_MAX = 80;

export type Board = {
  readonly read: (ctx: Ctx<PiRoamPrincipal>) => Promise<readonly Element[]>;
  readonly write: (elements: readonly Element[], ctx: Ctx<PiRoamPrincipal>) => Promise<readonly string[]>;
};

export async function startPlanned(items: readonly Planned[], board: Board, workspace: WorkspaceId, ctx: Ctx<PiRoamPrincipal>): Promise<void> {
  const waits = new Map(shown(await board.read(ctx)).flatMap((one) => (one.task ? [[one.id, one.text?.trim()] as const] : [])));
  const all = items.filter(({ id }) => waits.has(id)).map((one) => ({ ...one, name: nameOf(waits.get(one.id) || one.task) }));
  const here = (await ctx.get(Workspace, { workspace })).info.value;
  const from = here.kind === SessionWorkspace.name ? here.workspace : undefined;
  const project = from === undefined ? here.workspace : here.parent;
  const make = project ? withTicks(await placeOf(project, ctx), "make") : undefined;
  if (!make) throw mayNotStart();
  for (const one of all) {
    const { workspace } = await make.makeWorkspace({ kind: SessionWorkspace.name, name: one.name, input: {} }, ctx);
    const session = sessionOf(workspace);
    const others = all.filter((other) => other !== one).map(({ name }) => name);
    await say(session, firstMessage(one, others, from), ctx);
    await write(board, one.id, { task: "", sessions: { add: [session] } }, ctx);
  }
}

const mayNotStart = () => forbidden("whiteboard: you may not start sessions in this project", { message: messages.message("mayNotStart") });

async function placeOf(workspace: WorkspaceId, ctx: Ctx<PiRoamPrincipal>) {
  try {
    return await ctx.get(Workspace, { workspace });
  } catch (error) {
    throw isChordError(error, "forbidden") ? mayNotStart() : error;
  }
}

const nameOf = (words: string) => words.trim().split("\n")[0]!.slice(0, NAME_MAX);

function firstMessage({ name, task }: Planned & { readonly name: string }, others: readonly string[], from: WorkspaceId | undefined): string {
  const beside = others.length > 0 ? ` Other sessions work at the same time, in the same folder, on: ${others.join(", ")}.` : "";
  const report = from === undefined ? "" : `\nWhen you are done or stuck, tell that session once: await ${SEND}({ session: "${from}", message })`;
  return `${task}\n\nYou work on "${name}", an item on the whiteboard${from === undefined ? "" : ` of session ${from}`}.${beside}${report}`;
}

async function say(session: SessionId, text: string, ctx: Ctx<PiRoamPrincipal>): Promise<void> {
  const { list } = await ctx.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
  const [row] = (await until(list, ({ rows }) => rows.length > 0, ctx)).rows;
  const agent = await ctx.get(AgentKind.contract, { workspace: session, thing: idOf(AgentKind, row!)! });
  const conversation = (await until(agent.main, (key) => key !== null, ctx))!;
  const feed = withTicks(await ctx.get(AgentConversation, { session, conversation }), "send");
  if (!feed) throw mayNotStart();
  await feed.submit({ parts: [text], whenBusy: "followUp", requestId: uuidv7() }, ctx);
}

async function write(board: Board, id: string, work: Work, ctx: Ctx<PiRoamPrincipal>): Promise<void> {
  for (let tries = 0; tries < 5; tries++) {
    const item = (await board.read(ctx)).find((one) => one.id === id && !one.isDeleted);
    if (!item || (await board.write([assigned(item, work)], ctx)).length > 0) return;
  }
}
