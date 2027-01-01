import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pluginFile } from "@earendil-works/chord/plugins";
import { allow, constant, defineFacet, deny, type PluginSourceKey, sleep, until } from "@earendil-works/pi-roam/v1";
import { ServerRuntime, thingServer } from "@earendil-works/pi-roam/v1/server";
import { Preferences } from "@earendil-works/pi-roam/v1/server/preferences";
import { Loom, PageKind, Progress, PutOff } from "./contract.ts";
import { guide } from "./plugin.ts";
import { type Release, readChangelog } from "./src/changelog.ts";
import { withHistory } from "./src/history.ts";
import { filesOf, findNewer, isNewer } from "./src/releases.ts";

const LOOM = "yassimba.";
/** Pi itself looks once a day. GitHub keeps an answer for 5 minutes, so looking more often finds nothing sooner. */
const LOOK_EVERY_MS = 10 * 60_000;

type Newer = { from: string; version: string; source: PluginSourceKey; changes: Release[] };

export default defineFacet((host, self) => {
  self.contribute(Preferences, [Progress, PutOff]);
  thingServer(host, PageKind, { implement: () => ({}) });

  host.serve(
    Loom,
    (_params, _principal, _admitted, self) => {
      const runtime = self.registry(ServerRuntime);
      const found = self.follow((observer, ctx) => runtime.value.plugins.discovery(observer, ctx));
      const releases = self.writable(withHistory([]));
      // The guide still works without a changelog.
      void readFile(resolve(pluginFile("."), "../../CHANGELOG.md"), "utf8")
        .then((text) => releases.set(withHistory(readChangelog(text))))
        .catch(() => {});
      const ours = self.derive([found], ([{ plugins }]) =>
        plugins.flatMap(({ manifest, verdict, switch: position }) =>
          manifest?.name.startsWith(LOOM) && verdict.kind === "chosen" && position !== null
            ? [{ name: manifest.name, title: manifest.title, version: manifest.version ?? "", on: position.kind === "required" || position.on }]
            : [],
        ),
      );
      const version = self.derive([ours], ([all]) => all.find(({ name }) => name === guide.name)?.version ?? "");
      const listing = self.follow((observer, ctx) => runtime.value.plugins.sources.listed(observer, ctx));
      const newer = self.writable<Newer | null>(null);
      // Pi keeps this object only while someone has a page open.
      self.onLive(async (ctx) => {
        for (;;) {
          const listed = await until(listing, ({ kind }) => kind === "ready", ctx);
          await until(version, (it) => it !== "", ctx);
          const path = found.value.plugins.find(({ manifest, verdict }) => manifest?.name === guide.name && verdict.kind === "chosen")?.plugin;
          const ours = listed.kind === "ready" ? listed.sources.find(({ repository }) => path?.startsWith(`${repository}/`)) : undefined;
          const files = ours && !ours.pinned ? filesOf(ours.running) : undefined;
          if (!ours || !files) newer.set(null);
          else {
            try {
              const from = version.value;
              const release = await findNewer(files, from, ctx.abortSignal);
              newer.set(release ? { ...release, from, source: ours.source } : null);
            } catch {
              // Offline, or GitHub has a problem: the next look can work.
            }
          }
          await sleep(LOOK_EVERY_MS, ctx);
        }
      });
      return {
        version,
        newer: self.derive([newer, version], ([release, now]) => (release && isNewer(release.version, now) ? release : null)),
        parts: self.derive([ours], ([all]) => all.map(({ name, title, on }) => ({ name: name.slice(LOOM.length), title, on }))),
        releases: self.derive([releases], ([all]) => all),
      };
    },
    {
      admit: (_params, principal) => constant(principal.kind === "person" ? allow({ person: principal.person }) : deny("guide: only people have access")),
    },
  );
});
