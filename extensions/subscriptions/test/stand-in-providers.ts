// The server's contracts as `provider-accounts.ts` asks them, with a log of what was asked: secrets must not be read too early.
import { BACKGROUND_CONTEXT, type Ctx, constant, type PiRoamPrincipal, RolePlaces, type SessionId, ThingsList, Workspace } from "@earendil-works/pi-roam/v1";
import { builtInKindOf, ModelProvider, type ProviderId, SessionModels } from "@earendil-works/pi-roam/v1/providers";
import { OneThing, ThingRecords, Things } from "@earendil-works/pi-roam/v1/server";
import { Secrets } from "@earendil-works/pi-roam/v1/server/secrets";
import { AutoSwitch } from "../auto-switch.ts";
import type { UsageSource } from "../contract.server.ts";
import type { PluginUsage } from "../plugin-usage.ts";

export const direct = "direct" as ProviderId;
export const codex = "codex" as ProviderId;
export const work = "work" as SessionId;
export const home = "home" as SessionId;
const TYPES = new Map<string, string>([
  [direct, "openai"],
  [codex, "openai-codex"],
  ["key", "openrouter"],
  ["radius", "radius"],
  ["copilot", "github-copilot"],
  ["gateway", "compatible"],
]);
const rowsOf = (types: ReadonlyMap<string, string>) =>
  [...types].map(([thing, type]) => ({
    thing,
    name: thing,
    kind: thing === "radius" ? "pi.radius.models" : `pi.providers.${type}`,
    implements: ModelProvider.name,
  }));

// Stand in for the actual server contracts. Keep the listed rows deliberately wider than the live Use grants.
/** `tokens`: the access token of an account, where it is not the usual one. */
export function providers(types: ReadonlyMap<string, string> = TYPES, tokens: Readonly<Record<string, string>> = {}) {
  const rows = rowsOf(types);
  const calls: string[] = [];
  const grants = new Map<string, string[]>([
    [work, [direct]],
    [home, [codex]],
  ]);
  const state = {
    method: "oauth",
    status: "signedIn",
    source: "stored",
    where: "file",
    expires: Date.now() + 120000,
    access: "fake-access",
    accountId: "test-account",
    refresh: () => {},
    multiple: false,
    enterpriseUrl: undefined as string | undefined,
  };
  const server = {
    ...BACKGROUND_CONTEXT,
    get: async (contract: unknown, { thing, workspace, agents }: { thing: string; workspace: string; agents: string }) => {
      if (contract === SessionModels) {
        calls.push(`scope:${workspace}:${agents}`);
        if (!grants.has(workspace)) throw new Error("Unavailable");
        return {
          complete: constant(true),
          providers: {
            get value() {
              return grants.get(workspace);
            },
          },
          listed: constant({ rows: rows.map((r) => ({ provider: r.thing, name: r.name })) }),
        };
      }
      if (contract === Things)
        return {
          kindOf: async ({ thing }: { thing: string }) => {
            calls.push(`kind:${thing}`);
            return rows.find((r) => r.thing === thing)?.kind;
          },
        };
      if (contract === AutoSwitch) return { on: async () => false };
      if (contract === OneThing) return { thing: constant("radius-account") };
      if (contract === ThingRecords)
        return {
          records: {
            ofThing: {
              page: async ({ thing }: { thing: string }) => {
                calls.push(`records:${thing}`);
                if (thing === "key") return { items: [] };
                return { items: state.multiple ? [{ token: "a" }, { token: "b" }] : [{ token: "a" }] };
              },
            },
          },
        };
      if (contract === Secrets)
        return {
          get: async ({ thing }: { thing: string }) => {
            calls.push(`vault:${thing}`);
            return new TextEncoder().encode(
              JSON.stringify({
                type: "oauth",
                access: tokens[thing] ?? state.access,
                expires: state.expires,
                accountId: state.accountId,
                ...(thing === "copilot" ? { refresh: "github-token", enterpriseUrl: state.enterpriseUrl } : {}),
              }),
            );
          },
        };
      const providerType = types.get(thing);
      if (providerType && contract === builtInKindOf(providerType)?.contract) {
        calls.push(`metadata:${thing}`);
        return {
          info: state.method === "missing" ? undefined : constant({ providerType, method: state.method, status: state.status }),
          get source() {
            return state.source === "missing" ? undefined : constant({ kind: state.source, where: state.where });
          },
          authorize: async () => {
            calls.push(`authorize:${thing}`);
            state.refresh();
            return { auth: { apiKey: "configured-key" } };
          },
        };
      }
      throw new Error("Unexpected server contract");
    },
  } as unknown as Ctx<PiRoamPrincipal>;
  const owner = {
    ...BACKGROUND_CONTEXT,
    get: async (contract: unknown) => {
      if (contract === Workspace) return { info: constant({ workspace: "root" }) };
      if (contract === RolePlaces) return { list: constant({ rows: [] }) };
      if (contract === ThingsList) return { list: constant({ rows }) };
      throw new Error("Owner context cannot access credentials");
    },
  } as unknown as Ctx<PiRoamPrincipal>;
  const plugins = (...sources: UsageSource[]): PluginUsage => ({ sources, host: { root: (work) => work(server) } });
  return { calls, server, owner, state, grants, plugins };
}
