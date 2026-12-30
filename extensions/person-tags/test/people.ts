import { delimiter, join } from "node:path";
import {
  type Ctx,
  BACKGROUND_CONTEXT as context,
  idOf,
  type PersonId,
  type PiRoamPrincipal,
  Request,
  type RequestId,
  RequestInbox,
  type SessionId,
  type ThingId,
  ThingsList,
  until,
  uuidv7,
  withTicks,
} from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { PartyMention } from "@earendil-works/pi-roam/v1/mentions";
import { AgentConversation, AgentKind } from "@earendil-works/pi-roam/v1/sessions";
import { type PagePerson, type TestServer, within } from "@earendil-works/pi-roam/v1/testing";

process.env.PATH = `${join(import.meta.dirname, "quiet")}${delimiter}${process.env.PATH}`;

export function done(t: TestServer, who: PagePerson, request: RequestId) {
  return as(t, who, async (ctx) => (await ctx.get(Request, { request })).answer?.({ answer: {} }, ctx));
}

export function tag(person: PersonId, label: string) {
  return { kind: "mention", type: PartyMention.name, subject: { kind: "person", person }, label } as const;
}

export async function say(t: TestServer, session: SessionId, who: PagePerson, to: "agent" | "people", parts: (string | ReturnType<typeof tag>)[]) {
  await as(t, who, async (ctx) => {
    const things = await ctx.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
    const [row] = (await until(things.list, (list) => list.rows.length > 0, within("the agent", ctx))).rows;
    const agent = await ctx.get(AgentKind.contract, { workspace: session, thing: idOf(AgentKind, row) as ThingId });
    const conversation = (await until(agent.main, (key) => key !== null, within("the conversation", ctx))) as ConversationKey;
    const feed = await ctx.get(AgentConversation, { session, conversation });
    await withTicks(feed, "send")?.submit({ parts, whenBusy: "steer", to, requestId: uuidv7() }, ctx);
  });
}

export function inbox(t: TestServer, who: PagePerson, count: number) {
  return as(t, who, async (ctx) => {
    const held = await ctx.get(RequestInbox, {});
    const watching = await held.revision.watch(ctx);
    try {
      for (;;) {
        const seen = held.revision.value;
        const { rows } = await held.actionablePage({ limit: 10 }, ctx);
        if (rows.length === count) return rows;
        await until(held.revision, (now) => now !== seen, within(`${count} Inbox items`, ctx));
      }
    } finally {
      await watching.stop();
    }
  });
}

async function as<T>(t: TestServer, who: PagePerson, run: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>): Promise<T> {
  return (await t.client(who, context)).root(run, context);
}
