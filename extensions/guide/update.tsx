import { Button, ButtonLink } from "@earendil-works/elanor-react";
import type { PluginSourceKey } from "@earendil-works/pi-roam/v1";
import { ControlPlugins } from "@earendil-works/pi-roam/v1/control";
import { MyPreferences } from "@earendil-works/pi-roam/v1/preferences";
import { homePath, useAction, useHeld, useLinkHref, useMessages, usePageSlot } from "@earendil-works/pi-roam/v1/web";
import { PluginsApp } from "@earendil-works/pi-roam/v1/web/chrome";
import { usePreference } from "@earendil-works/pi-roam/v1/web/preferences";
import { useEffect, useEffectEvent } from "react";
import { Loom, PutOff } from "./contract.ts";
import { type Update, UpdateNow } from "./contract.web.ts";
import { messages } from "./messages.ts";
import type { Release } from "./src/changelog.ts";
import { Strip } from "./strip.tsx";
import { useGuidePage, useOwner } from "./use-guide.ts";

const NEWER = ["newer"] as const;
const VERSION = ["version"] as const;
const NOTHING = [] as const;

export type ShownUpdate = Omit<Update, "step"> & { readonly step: Update["step"] | "offer"; readonly changes: readonly Release[] };

function useNewer() {
  const hold = useHeld(Loom, {}, NEWER);
  return hold.kind === "ready" ? hold.held.data.newer : undefined;
}

/** The update that an owner can start or has started. Nobody else can update Loom. */
export function useUpdate(): ShownUpdate | undefined {
  const owner = useOwner();
  const newer = useNewer();
  const [now] = usePageSlot(UpdateNow);
  if (!owner) return undefined;
  const changes = newer?.changes ?? [];
  if (now) return { ...now, changes };
  return newer ? { from: newer.from, to: newer.version, source: newer.source, step: "offer", why: "", changes } : undefined;
}

/** Whether the owner put off the version that is out. Missing until Pi has loaded it. */
export function usePutOff(): boolean | undefined {
  const [version] = usePreference(PutOff);
  const isLoaded = useHeld(MyPreferences, { key: PutOff.name }, NOTHING).kind === "ready";
  const newer = useNewer();
  return isLoaded && newer ? newer.version === version : undefined;
}

type UpdateLineProps = { readonly update: ShownUpdate; readonly canPutOff?: boolean };

export function UpdateLine({ update, canPutOff }: UpdateLineProps) {
  const { t } = useMessages(messages);
  const [, setNow] = usePageSlot(UpdateNow);
  const [, setPutOff] = usePreference(PutOff);
  const { run } = useAction();
  const page = useGuidePage();
  const href = useLinkHref();
  const { changes: _, ...rest } = update;
  const start = () => setNow({ ...rest, step: "asked", why: "" });
  if (update.step === "asked" || update.step === "working") return <Strip isQuiet text={t("updating", update.to)} />;
  if (update.step === "restart")
    return (
      <Strip isQuiet text={t("restartPi")}>
        <ButtonLink href={href(homePath([], PluginsApp))}>{t("openPlugins")}</ButtonLink>
      </Strip>
    );
  return (
    <Strip isQuiet text={update.step === "failed" ? t("updateFailed", update.why) : t("updateOut", update.to)}>
      <Button data-guide-update="" hierarchy={canPutOff ? "secondary" : "primary"} onClick={start}>
        {t(update.step === "failed" ? "tryAgain" : "update")}
      </Button>
      {canPutOff ? (
        <>
          <Button hierarchy="tertiary" onClick={() => page?.open("news")}>
            {t("whatIsIn")}
          </Button>
          <Button
            hierarchy="tertiary"
            onClick={() => {
              setNow(null);
              void run((ctx) => setPutOff(update.to, ctx));
            }}
          >
            {t("later")}
          </Button>
        </>
      ) : null}
    </Strip>
  );
}

/** Updates Loom for the whole page, so the owner can go on elsewhere, and then shows what is new. */
export function UpdateHold() {
  const [now, setNow] = usePageSlot(UpdateNow);
  const loom = useHeld(Loom, {}, VERSION);
  const page = useGuidePage();
  const isDone = now !== null && now.step !== "restart" && loom.kind === "ready" && !["", now.from].includes(loom.held.data.version);
  const show = useEffectEvent(() => {
    setNow(null);
    page?.open("news");
  });
  const canShow = page !== undefined;
  useEffect(() => {
    if (isDone && canShow) show();
  }, [isDone, canShow]);
  return now && !isDone && (now.step === "asked" || now.step === "working") ? <Updating now={now} setNow={setNow} /> : null;
}

function Updating({ now, setNow }: { readonly now: Update; readonly setNow: (now: Update) => void }) {
  const { t } = useMessages(messages);
  const plugins = useHeld(ControlPlugins, {}, NOTHING);
  const held = plugins.kind === "ready" ? plugins.held : undefined;
  const { run } = useAction(held);
  const start = useEffectEvent(async () => {
    if (!held || now.step !== "asked") return;
    const { plain } = held;
    const source = now.source as PluginSourceKey;
    setNow({ ...now, step: "working" });
    const fail = (why: string) => setNow({ ...now, step: "failed", why });
    const result = await run(async (ctx) => {
      // Pi updates to what its last look found, which can be a day old.
      const found = (await plain.checkUpdates({}, ctx)).find((it) => it.source === source)?.update?.result;
      if (found?.kind === "blocked") return t("needsPi", found.needs);
      if (found?.kind === "failed") return t("noInternet");
      const { sources, restartNeeded } = await plain.update({ source }, ctx);
      const outcome = sources.find((it) => it.source === source)?.outcome;
      if (outcome && "why" in outcome) return outcome.why;
      if (outcome?.kind !== "updated") return t("notInstalled");
      if (restartNeeded) setNow({ ...now, step: "restart" });
      return undefined;
    });
    if (result.kind === "failed") fail(result.error);
    else if (result.kind === "done" && result.value !== undefined) fail(result.value);
  });
  useEffect(() => {
    if (held) void start();
  }, [held]);
  return null;
}
