import { readFile } from "node:fs/promises";
import { pluginFile } from "@earendil-works/chord/plugins";
import {
  allow,
  type Ctx,
  constant,
  contribute,
  defineFacet,
  deny,
  type EpochMs,
  type FacetHost,
  forbidden,
  idOf,
  invalid,
  type PiRoamPrincipal,
  type Static,
  sessionOf,
  ThingsList,
  until,
  Workspace,
  type WorkspaceId,
  withTicks,
} from "@earendil-works/pi-roam/v1";
import { Http, type HttpResponse, PublicAddresses, ServerRuntime, serveSelections, thingServer, WorkspaceKindOf } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
  type AgentAutomation,
  AgentAutomations,
  type AgentWhen,
  AllAutomations,
  type AutomationId,
  AutomationKind,
  OverviewKind,
  Projects,
  type When,
} from "./contract.ts";
import { Door, EXAMPLE, receive, serveDoor } from "./door.ts";
import { messages } from "./messages.ts";
import { automations as plugin } from "./plugin.ts";
import { BODY_MAX, isJson } from "./src/payload.ts";
import { hasWebhook, momentOf } from "./src/when.ts";
import { AutomationStore, plannedDays, RUNS_KEPT, serveStore } from "./store.ts";
import { SCRIPT_PATH } from "./vendor/address.ts";

const HOOKS = plugin.route("hook");
const RUNS_SHOWN = 20;
const DAYS_SHOWN = 31;
const EXAMPLE_MS = 20_000;

export default defineFacet((host) => {
  serveStore(host);
  serveDoor(host);
  serveSelections(host, [AllAutomations, Projects]);
  serveKind(host);
  thingServer(host, OverviewKind, { implement: () => ({}) });
  serveAgents(host);
  serveHooks(host);
  contribute(host, plugin.id("echarts"), (self) =>
    // A script element carries no sign-in, and this one is the same for everybody.
    self.contribute(Http, { routes: { [`GET ${SCRIPT_PATH}`]: { public: true, handler: echarts } }, scripts: [SCRIPT_PATH] }),
  );
});

function serveKind(host: FacetHost<PiRoamPrincipal>): void {
  thingServer(host, AutomationKind, {
    implement: ({ thing: automation, workspace, self }) => {
      const door = self.get(Door, {});
      const store = self.get(AutomationStore, {});
      const runtime = self.registry(ServerRuntime);
      const addresses = self.registry(PublicAddresses);
      const read = self.liveQuery(store.rows.one, { automation }, { first: 1 });
      const runs = self.liveQuery(store.runs.of, { automation }, { first: RUNS_SHOWN });
      const row = self.derive([read], ([{ rows }]) => rows[0]);
      const address = async (ctx: Ctx<PiRoamPrincipal>) => {
        const [found] = (await store.rows.one.page({ automation }, 1, ctx)).items;
        if (found === undefined || !hasWebhook(found.when)) throw invalid("args", "automations: it has no webhook");
        let internet = await door.origin({}, ctx);
        // Until another service calls, somebody is setting it up. Later, one who closed it wants it closed.
        const used = async () => (await store.runs.of.page({ automation }, RUNS_KEPT, ctx)).items.some(({ from }) => from === "webhook");
        if (internet === null && !(await used())) {
          await door.open({ session: sessionOf(workspace) }, ctx);
          internet = await door.origin({}, ctx);
        }
        if (internet !== null) return { url: `${internet}/hook/${found.hook}`, public: true };
        const own = addresses.value.find((address) => address.kind === "host");
        const base = own?.kind === "host" ? own.origin : `http://localhost:${runtime.value.listening()?.port}`;
        // A Tailscale name is one inside its own network.
        return { url: `${base}${HOOKS}/${found.hook}`, public: own?.kind === "host" && !own.origin.endsWith(".ts.net") };
      };
      return {
        task: () => self.derive([row], ([row]) => row?.task ?? ""),
        check: () => self.derive([row], ([row]) => row?.check ?? ""),
        when: () => self.derive([row], ([row]) => row?.when ?? { kind: "webhook" as const }),
        paused: () => self.derive([row], ([row]) => row?.paused ?? false),
        nextAt: () => self.derive([row], ([row]) => row?.nextAt ?? (0 as EpochMs)),
        runs: () => self.derive([runs], ([{ rows }]) => [...rows]),
        days: () => self.derive([self.liveQuery(store.days.of, { automation }, { first: DAYS_SHOWN })], ([{ rows }]) => [...rows]),
        planned: () => self.derive([row], ([row]) => (row === undefined ? [] : plannedDays(row, Date.now()))),
        change: async (args, ctx) => {
          await store.change({ automation, ...args }, ctx);
          if (args.when && hasWebhook(args.when)) await door.open({ session: sessionOf(workspace) }, ctx);
          else if (args.when) await door.tidy({}, ctx);
          return null;
        },
        pause: (_args, ctx) => store.pause({ automation, paused: true }, ctx),
        resume: (_args, ctx) => store.pause({ automation, paused: false }, ctx),
        runNow: (_args, ctx) => store.runNow({ automation }, ctx),
        again: ({ run }, ctx) => store.again({ automation, run }, ctx),
        example: async ({ data }, ctx) => {
          if (!isJson(data)) throw invalid("args", "automations: `data` is not JSON", { message: messages.message("notJson") });
          const [row] = (await store.rows.one.page({ automation }, 1, ctx)).items;
          if (row?.when.kind !== "webhook") throw invalid("args", "automations: a call brings it no data: run it without `data`");
          // Over the address that others call, so that it shows whether they can.
          const { url } = await address(ctx);
          const headers = { "content-type": "application/json", [EXAMPLE]: "1" };
          const status = await fetch(url, { method: "POST", headers, body: data, signal: AbortSignal.timeout(EXAMPLE_MS) }).then(
            (answer) => answer.status,
            () => 0,
          );
          if (status === 202) return null;
          const why = ({ 409: "examplePaused", 413: "exampleLarge", 429: "exampleBusy" } as const)[status] ?? "exampleLost";
          throw invalid("args", `automations: its webhook did not take the call (${status || "no answer"})`, { message: messages.message(why) });
        },
        data: ({ run }, ctx) => store.data({ automation, run }, ctx),
        address: (_args, ctx) => address(ctx),
      };
    },
    making: async ({ thing, workspace, input }, ctx) => {
      if ((await ctx.get(WorkspaceKindOf, { workspace })).kind.value !== SessionWorkspace.name)
        throw invalid("args", "automations: an automation lives in a session, whose agent does the task", { message: messages.message("makeInSession") });
      await (await ctx.get(AutomationStore, {})).prepare({ automation: thing, task: input.task, check: input.check ?? "", when: input.when }, ctx);
    },
    made: async ({ thing, workspace, input }, ctx) => {
      await (await ctx.get(AutomationStore, {})).stands({ automation: thing }, ctx);
      if (hasWebhook(input.when)) await (await ctx.get(Door, {})).open({ session: sessionOf(workspace) }, ctx);
    },
    deleted: async (thing, ctx) => {
      await (await ctx.get(AutomationStore, {})).clear({ automation: thing }, ctx);
      await (await ctx.get(Door, {})).tidy({}, ctx);
    },
  });
}

function serveAgents(host: FacetHost<PiRoamPrincipal>): void {
  host.serve(
    AgentAutomations,
    (_params, _principal, { session }) => {
      // A session is a workspace, by the same id.
      const workspace = session as unknown as WorkspaceId;
      const list = async (ctx: Ctx<PiRoamPrincipal>) => {
        const things = await ctx.get(ThingsList, { workspace, kind: AutomationKind.name, from: "here" });
        return (await until(things.list, () => true, ctx)).rows.map((row) => ({ id: idOf(AutomationKind, row) as AutomationId, name: row.name }));
      };
      const one = async (id: string | undefined, ctx: Ctx<PiRoamPrincipal>) => {
        const found = (await list(ctx)).find((each) => each.id === id);
        if (!found) throw invalid("args", `automations: no automation ${id ?? "without an id"} in this session: "list" shows them`);
        return found;
      };
      const place = async (ctx: Ctx<PiRoamPrincipal>) => ctx.get(Workspace, { workspace });
      const editing = async (id: AutomationId, ctx: Ctx<PiRoamPrincipal>) =>
        withTicks(await ctx.get(AutomationKind.contract, { workspace, thing: id }), "edit") ?? refuse();
      const shown = async ({ id, name }: { id: AutomationId; name: string }, ctx: Ctx<PiRoamPrincipal>): Promise<AgentAutomation> => {
        const ref = await editing(id, ctx);
        const store = await ctx.get(AutomationStore, {});
        const [row] = (await store.rows.one.page({ automation: id }, 1, ctx)).items;
        if (!row) throw invalid("args", `automations: ${id} was deleted`);
        const runs = (await store.runs.of.page({ automation: id }, 3, ctx)).items;
        const address = hasWebhook(row.when) ? await ref.address({}, ctx) : undefined;
        return {
          id,
          name,
          task: row.task,
          ...(row.check === "" ? {} : { check: row.check }),
          when: whenText(row.when),
          paused: row.paused,
          ...(row.nextAt === 0 ? {} : { next: new Date(row.nextAt).toISOString() }),
          ...(address === undefined ? {} : { webhook: { url: address.url, note: address.public ? PUBLIC : LOCAL } }),
          runs: runs.map(({ state, from, startedAt, text }) => ({ state, from, started: new Date(startedAt).toISOString(), text })),
        };
      };
      return {
        set: async ({ id, name, task, when: said, check }, ctx) => {
          const when = said && whenOf(said);
          if (id === undefined) {
            if (name === undefined || task === undefined || when === undefined)
              throw invalid("args", "automations: a new automation needs `name`, `task` and `when`");
            const make = withTicks(await place(ctx), "make") ?? refuse();
            const { thing } = await make.makeThing({ kind: AutomationKind.name, name, input: { task, when, ...(check === undefined ? {} : { check }) } }, ctx);
            return shown({ id: thing as unknown as AutomationId, name }, ctx);
          }
          const found = await one(id, ctx);
          await (await editing(found.id, ctx)).change(
            { ...(task === undefined ? {} : { task }), ...(check === undefined ? {} : { check }), ...(when === undefined ? {} : { when }) },
            ctx,
          );
          if (name !== undefined) await (withTicks(await place(ctx), "rename") ?? refuse()).renameThing({ thing: found.id, name }, ctx);
          return shown({ id: found.id, name: name ?? found.name }, ctx);
        },
        manage: async ({ action, id, data }, ctx) => {
          if (action === "list") return { automations: await Promise.all((await list(ctx)).map((each) => shown(each, ctx))) };
          const found = await one(id, ctx);
          if (action === "delete") {
            await (withTicks(await place(ctx), "move") ?? refuse()).removeThing({ thing: found.id }, ctx);
            return { automations: [] };
          }
          const ref = await editing(found.id, ctx);
          if (action === "run" && data !== undefined) await ref.example({ data }, ctx);
          else await { pause: ref.pause, resume: ref.resume, run: ref.runNow }[action]({}, ctx);
          return { automations: [await shown(found, ctx)] };
        },
      };
    },
    {
      admit: (_params, principal) =>
        constant(principal.kind === "worker" ? allow({ session: principal.session }) : deny("automations: a session's agents only")),
    },
  );
}

const PUBLIC = "It works from the internet. Whoever has this address can start the automation: treat it as a password.";
const LOCAL =
  "It only works from this computer or its own network. For calls from the internet, the owner signs in under Global, Radius and turns on Remote access; then set `when` to a webhook again. Tell the person if that is in the way.";

function refuse(): never {
  throw forbidden("automations: the agents of this session may not change things in it");
}

function whenOf(said: Static<typeof AgentWhen>): Static<typeof When> {
  if ("cron" in said)
    return {
      kind: "cron",
      cron: said.cron,
      timezone: said.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone,
      ...(said.webhook ? { webhook: true } : {}),
    };
  if (!("at" in said)) return { kind: "webhook" };
  try {
    return { kind: "once", at: momentOf(said.at, Date.now()) as EpochMs };
  } catch (error) {
    throw invalid("args", `automations: ${(error as Error).message}`);
  }
}

function whenText(when: Static<typeof When>): string {
  if (when.kind === "cron") return `cron ${when.cron} (${when.timezone})${when.webhook ? ", and when its webhook is called" : ""}`;
  return when.kind === "once" ? `once at ${new Date(when.at).toISOString()}` : "when its webhook is called";
}

async function echarts() {
  const script = await readFile(pluginFile("vendor/echarts.js.gz"));
  return {
    kind: "bytes" as const,
    mime: "text/javascript",
    size: script.length,
    read: async (offset: number, length: number) => script.subarray(offset, offset + length),
    // Its address changes with its content.
    headers: { "Content-Encoding": "gzip", "Cache-Control": "public, max-age=31536000, immutable" },
  };
}

/** Pi's own address takes calls too, for services on this computer or its network. */
function serveHooks(host: FacetHost<PiRoamPrincipal>): void {
  contribute(host, plugin.id("hooks"), (self) => {
    const store = self.get(AutomationStore, {});
    self.contribute(Http, {
      routes: {
        [`POST ${HOOKS}/:hook`]: {
          crossSite: true,
          handler: async (request, ctx): Promise<HttpResponse> => {
            const chunks: Uint8Array[] = [];
            for await (const chunk of request.body(BODY_MAX)) chunks.push(chunk);
            const call = {
              hook: request.params.hook ?? "",
              body: Buffer.concat(chunks).toString("utf8"),
              header: (name: string) => request.headers.get(name) ?? undefined,
            };
            const { status, answer } = await receive(call, (args) => store.called(args, ctx));
            return { kind: "json", status, value: { answer }, headers: { "cache-control": "no-store" } };
          },
        },
      },
    });
  });
}
