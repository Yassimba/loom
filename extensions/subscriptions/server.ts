// Serves the accounts to owners' pages and to a session's agents.
import { allow, constant, defineFacet, deny } from "@earendil-works/pi-roam/v1";
import { admitOwner, ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { Preferences } from "@earendil-works/pi-roam/v1/server/preferences";
import { AutoSwitch, serveAutoSwitch } from "./auto-switch.ts";
import { UsageSources } from "./contract.server.ts";
import { RailPanelPreference, type SubscriptionAccount, Subscriptions, SubscriptionsWorkerReader } from "./contract.ts";
import { createOwnerAccounts } from "./owner-accounts.ts";
import { resolveSessionAccounts, type ServerContext, sessionModels } from "./provider-accounts.ts";
import { createSubscriptionService } from "./service.ts";

export default defineFacet((host, self) => {
  self.contribute(Preferences, [RailPanelPreference]);
  host.serve(UsageSources, { compose: (table) => table.flatMap(({ value }) => value) });
  serveAutoSwitch(host);
  const autoSwitch = async (server: ServerContext) => (await server.get(AutoSwitch, {})).on({}, server);
  // One for every page and chat: a provider also limits how often its usage is read.
  const service = createSubscriptionService();
  const ownerAccounts = createOwnerAccounts(service);

  host.serve(
    Subscriptions,
    (_params, _principal, _admitted, objSelf) => {
      const runtime = objSelf.registry(ServerRuntime);
      const sources = objSelf.registry(UsageSources);
      const accounts = objSelf.writable<SubscriptionAccount[]>([]);
      const switches = objSelf.writable(false);
      return {
        accounts: objSelf.derive([accounts], ([now]) => now),
        autoSwitch: objSelf.derive([switches], ([now]) => now),
        async refresh({ manual }, callCtx) {
          const { host } = runtime.value;
          accounts.set(await ownerAccounts(callCtx, { sources: sources.value, host }, manual));
          switches.set(await host.root(autoSwitch, callCtx));
          return null;
        },
        async setAutoSwitch(change, callCtx) {
          await runtime.value.host.root(async (server) => (await server.get(AutoSwitch, {})).set(change, server), callCtx);
          switches.set(change.on);
          return null;
        },
      };
    },
    { admit: admitOwner },
  );

  host.serve(
    SubscriptionsWorkerReader,
    (_params, _principal, { session }, objSelf) => {
      const runtime = objSelf.registry(ServerRuntime);
      const sources = objSelf.registry(UsageSources);
      return {
        list: async ({ refresh, providerId }, callCtx) => {
          const { host } = runtime.value;
          const resolved = await resolveSessionAccounts(session, { sources: sources.value, host }, callCtx, providerId);
          const accounts = await service(resolved, refresh === true);
          if (accounts.length === 0) return { accounts, autoSwitch: false };
          // Use can be revoked while a slower provider is polling. Check all rows, including cached
          // and status-only ones, against a fresh permission snapshot without resolving secrets again.
          return host
            .root(async (server) => {
              const models = await sessionModels(server, session);
              const allowed = new Set(models.providers.value);
              return {
                accounts: accounts.filter((account) => allowed.has(account.providerId)),
                autoSwitch: await autoSwitch(server),
              };
            }, callCtx)
            .catch(() => ({ accounts: [], autoSwitch: false }));
        },
      };
    },
    {
      admit: (_params, principal) =>
        principal.kind === "worker" ? constant(allow({ session: principal.session })) : constant(deny("yassimba.subscriptions: worker reader only")),
    },
  );
});
