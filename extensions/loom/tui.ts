// ADHD mode in `loom`: /adhd switches it in this chat, /adhd always for every chat you start.
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { type Ctx as Context, type Host, type PiRoamPrincipal, type SessionId, until } from "@earendil-works/pi-roam/v1";
import { MyPreferences, readPreferenceValue } from "@earendil-works/pi-roam/v1/preferences";
import { Always, Mode } from "./adhd/contract.ts";

type Roam = { readonly host: Host<PiRoamPrincipal>; readonly context: Context<PiRoamPrincipal>; readonly session?: SessionId };
type Ctx = ExtensionContext & { readonly roam: Roam };

const CHOICES = {
  on: "In this chat",
  off: "Not in this chat",
  always: "In this chat and every new one you start",
  "always off": "No longer in new chats",
};

async function always({ host, context }: Roam, on?: boolean): Promise<boolean> {
  const mine = await host.get(MyPreferences, { key: Always.name }, context);
  try {
    if (on !== undefined) {
      await mine.set({ version: Always.version, value: on }, context);
      return on;
    }
    return readPreferenceValue(Always, await until(mine.current, () => true, context));
  } finally {
    mine.release();
  }
}

/** Sets it in this chat, or in the next one while this has no message yet. Without `to` it only answers how it is. */
async function here(roam: Roam, to?: (now: boolean) => boolean): Promise<boolean> {
  const mode = await roam.host.get(Mode, { session: roam.session ?? "" }, roam.context);
  try {
    const now = (await until(mode.on, () => true, roam.context)) ?? (await always(roam));
    if (!to) return now;
    const on = to(now);
    await mode.set({ on }, roam.context);
    return on;
  } finally {
    mode.release();
  }
}

export default function adhdInLoom(pi: ExtensionAPI) {
  const show = (ctx: Ctx, on: boolean) => ctx.ui.setStatus("adhd", on ? "ADHD mode" : undefined);

  pi.registerCommand("adhd", {
    description: "Turn answers shaped for ADHD on or off in this chat: /adhd [on, off, always or always off]",
    getArgumentCompletions: (typed) =>
      Object.entries(CHOICES)
        .filter(([value]) => value.startsWith(typed))
        .map(([value, description]) => ({ value, label: value, description })),
    handler: async (argument, context) => {
      const ctx = context as unknown as Ctx;
      const choice = argument.trim().replace(/\s+/g, " ");
      try {
        if (choice && !Object.hasOwn(CHOICES, choice)) throw new Error("Type /adhd, /adhd on, /adhd off, /adhd always or /adhd always off");
        if (choice === "always off") {
          const now = await here(ctx.roam);
          await always(ctx.roam, false);
          // A chat without a message yet follows what was just turned off.
          show(ctx, ctx.roam.session ? now : await here(ctx.roam));
          return ctx.ui.notify("ADHD mode is off in new chats · /adhd turns it on or off in this one");
        }
        const on = await here(ctx.roam, (now) => (choice === "" ? !now : choice !== "off"));
        if (choice === "always") await always(ctx.roam, true);
        show(ctx, on);
        ctx.ui.notify(
          choice === "always"
            ? "ADHD mode is on in this chat and in every new one you start · /adhd always off stops that"
            : on
              ? "ADHD mode is on in this chat · /adhd turns it off"
              : "ADHD mode is off in this chat · /adhd turns it on",
        );
      } catch (error) {
        ctx.ui.notify(error instanceof Error ? error.message : String(error), "error");
      }
    },
  });

  // Someone may have switched it in Pi Roam.
  const refresh = async (_event: unknown, context: ExtensionContext) => {
    const ctx = context as Ctx;
    show(ctx, await here(ctx.roam));
  };
  pi.on("session_start", (event, ctx) => void refresh(event, ctx).catch(() => {}));
  pi.on("agent_settled", (event, ctx) => void refresh(event, ctx).catch(() => {}));
}
