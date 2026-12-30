// The tokens for GitLab sites. Pi's vault keeps them, encrypted; here is only which one belongs to which site.
import { type FacetHost, method, nullable, obj, type PiRoamPrincipal, query, str, ThingId } from "@earendil-works/pi-roam/v1";
import { Secrets, valueUnavailable, withSecret } from "@earendil-works/pi-roam/v1/server/secrets";
import { pipelines as plugin } from "./plugin.ts";

/** For the server alone. `thing` is the page: the tokens go when it goes. */
export const SiteTokens = plugin.local("site-tokens", {
  version: 1,
  params: {},
  members: {
    token: method(obj({ thing: ThingId, host: str() }), nullable(str())),
    keep: method(obj({ thing: ThingId, host: str(), token: str() })),
  },
});

const Kept = plugin.table("site-tokens", { version: 1, columns: { host: str(), secret: str() }, key: ["host"] });

export function serveSiteTokens(host: FacetHost<PiRoamPrincipal>): void {
  host.serve(SiteTokens, (_params, self) => {
    const rows = self.table(Kept);
    return {
      token: async ({ thing, host: site }, ctx) => {
        const row = await self.tx((tx) => tx.get(rows, { host: site }), ctx);
        if (!row) return null;
        const secrets = await ctx.get(Secrets, {});
        try {
          return await withSecret(secrets, { thing, token: row.secret }, (bytes) => new TextDecoder().decode(bytes), ctx);
        } catch (error) {
          // As after a restore without its key: ask for a new one.
          if (valueUnavailable(error)) return null;
          throw error;
        }
      },
      keep: async ({ thing, host: site, token }, ctx) => {
        const secrets = await ctx.get(Secrets, {});
        const secret = await secrets.put({ thing, value: new TextEncoder().encode(token) }, ctx);
        await self.tx(async (tx) => tx.put(rows, { host: site, secret }), ctx);
        const used: string[] = [];
        await self.tx(async (tx) => {
          used.length = 0;
          for await (const row of tx.rows(rows, query(Kept))) used.push(row.secret);
        }, ctx);
        await secrets.keepOnly({ thing, tokens: used }, ctx);
        return null;
      },
    };
  });
}
