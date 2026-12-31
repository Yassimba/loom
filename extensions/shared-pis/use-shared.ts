import { PI_WORKSPACE, RolePlaces } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { useHeld } from "@earendil-works/pi-roam/v1/web";
import { useMemo } from "react";
import { type SharedPi, SharedPis } from "./contract.ts";

const PIS = ["pis"] as const;
const REPOS = ["repos"] as const;
const NONE: readonly SharedPi[] = [];
const NO_REPOS: Readonly<Record<string, string>> = {};

export function useSharedPis(): readonly SharedPi[] | undefined {
  const held = useHeld(SharedPis, {}, PIS);
  return held.kind === "ready" ? held.held.data.pis : held.kind === "loading" ? undefined : NONE;
}

const MINE = { under: PI_WORKSPACE, kind: Project.name, containers: false, makes: "", activity: false } as const;
const LIST = ["list"] as const;

export function useOwnRepos(): Readonly<Record<string, string>> {
  const held = useHeld(SharedPis, {}, REPOS);
  const places = useHeld(RolePlaces, MINE, LIST);
  const repos = held.kind === "ready" ? held.held.data.repos : NO_REPOS;
  const rows = places.kind === "ready" ? places.held.data.list.rows : undefined;
  return useMemo(() => {
    const mine = new Set<string>(rows?.map(({ workspace }) => workspace));
    return Object.fromEntries(Object.entries(repos).filter(([project]) => mine.has(project)));
  }, [repos, rows]);
}
