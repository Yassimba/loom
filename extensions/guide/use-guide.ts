import { PI_WORKSPACE } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import { MyPreferences } from "@earendil-works/pi-roam/v1/preferences";
import { homePath, navigate, useAction, useHeld, useLinks, useMe, usePageSlot, useThings, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { usePreference } from "@earendil-works/pi-roam/v1/web/preferences";
import { useCallback, useMemo } from "react";
import { Loom, PageKind, Progress } from "./contract.ts";
import { HelpNow, type Tab, TabShown } from "./contract.web.ts";
import type { StepId } from "./src/features.ts";
import type { Progress as Shown } from "./src/progress.ts";

const NOTHING = [] as const;
const INFO = ["info"] as const;
const PARTS = ["parts"] as const;
const IN_CODING = { kind: "app" as const, app: CodingApp, piece: [] };

export function useOwner(): boolean {
  const me = useMe();
  return me?.kind === "person" && me.owner;
}

/** `progress` is missing until Pi has loaded it. */
export function useProgress() {
  const [value, set] = usePreference(Progress);
  // `usePreference` gives the default until it has loaded, and does not say so.
  const isLoaded = useHeld(MyPreferences, { key: Progress.name }, NOTHING).kind === "ready";
  const { run, error } = useAction();
  const save = useCallback(({ done, seen }: Shown) => void run((ctx) => set({ done: [...done], seen: seen && [...seen] }, ctx)), [run, set]);
  return { progress: isLoaded ? (value as Shown) : undefined, save, error };
}

/** Whether a plugin of Loom is on, and its title if this Pi has it. Missing until Pi has said so. */
export function useParts() {
  const hold = useHeld(Loom, {}, PARTS);
  const parts = hold.kind === "ready" ? hold.held.data.parts : undefined;
  return useMemo(() => {
    if (!parts) return undefined;
    const byName = new Map(parts.map((it) => [it.name, it]));
    return { isOn: (name: string) => byName.get(name)?.on === true, titleOf: (name: string) => byName.get(name)?.title };
  }, [parts]);
}

export function useGuidePage() {
  const links = useLinks();
  const things = useThings(PI_WORKSPACE, { kind: PageKind });
  const top = useWorkspace(PI_WORKSPACE, INFO);
  const [, setTab] = usePageSlot(TabShown);
  const thing = things.kind === "ready" ? things.rows[0]?.thing : undefined;
  if (thing === undefined || top.kind !== "ready") return undefined;
  const target = { kind: "thing" as const, workspace: top.held.data.info.workspace, thing };
  return {
    thing,
    href: links.href(target, IN_CODING),
    setTab,
    open: (tab: Tab) => {
      setTab(tab);
      links.open(target, IN_CODING);
    },
  };
}

/** Opens a new chat with `text` in its message box. */
export function useHelp() {
  const [, setHelp] = usePageSlot(HelpNow);
  return (step: StepId | null, text = "") => {
    setHelp({ step, fill: text, startedAt: Date.now(), chat: null, works: false });
    navigate(homePath([], CodingApp));
  };
}
