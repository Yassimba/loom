// What the model picker's panel (`model-picker.tsx`) and its sheet on a phone (`model-sheet.tsx`) share.

import type { KindName } from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import type { ModelInfo } from "@earendil-works/pi-roam/v1/providers";
import { useAction } from "@earendil-works/pi-roam/v1/web";
import { usePreference } from "@earendil-works/pi-roam/v1/web/preferences";
import { ProviderMark } from "@earendil-works/pi-roam/v1/web/providers";
import { useLayoutEffect, useRef } from "react";
import styles from "./model-picker.module.css";
import { type Account, type Memory, type Model, startLevel, withLevel } from "./models.ts";
import { ModelMemory } from "./own.ts";

export type Listed = Model<ModelInfo>;
export type Level = ModelChoice["thinking"];

/** What the picker shows as chosen. `level` is `undefined` for a model without thinking levels. */
export type Chosen = { readonly chosen: Listed | undefined; readonly level: Level | undefined };

const LEVEL_NAMES: Partial<Record<Level, string>> = {
  off: "Off",
  minimal: "Minimal",
  low: "Low",
  medium: "Medium",
  high: "High",
  xhigh: "Extra high",
  max: "Max",
};

export const levelName = (level: Level): string => LEVEL_NAMES[level] ?? level;

/** The person's stars and levels. `save` takes a change, so two quick ones both count. */
export function useMemory() {
  const [saved, set] = usePreference(ModelMemory);
  const latest = useRef(saved);
  useLayoutEffect(() => {
    latest.current = saved;
  }, [saved]);
  const action = useAction();
  const save = (change: (memory: Memory) => Memory) => {
    const next = change(latest.current);
    latest.current = next;
    void action
      .overlap((ctx) => set(next, ctx))
      .then((result) => {
        if (result.kind === "failed" && latest.current === next) latest.current = saved;
      });
  };
  return { memory: saved, save, error: action.error };
}

/** Picks a model or a level, and remembers the level of each model. */
export function usePicks({ chosen, level }: Chosen, onChange: (choice: ModelChoice) => void) {
  const { memory, save, error } = useMemory();
  const choose = (model: Listed, thinking: Level) => onChange({ provider: model.account.id as ModelChoice["provider"], model: model.info.model, thinking });
  return {
    memory,
    save,
    error,
    pickModel: (model: Listed) => {
      if (model.key === chosen?.key) return;
      if (chosen !== undefined && level !== undefined) save((last) => withLevel(last, chosen.key, level));
      choose(model, startLevel(memory, model) as Level);
    },
    pickLevel: (model: Listed, next: Level) => {
      save((last) => withLevel(last, model.key, next));
      if (next !== level) choose(model, next);
    },
  };
}

/**
 * The icon of the provider's kind, or Pi's generic icon if its plugin registered none. The account's first letter for a
 * compatible server, or if the kind can't be read. Empty while the kind loads, so no letter flashes first.
 */
export function Mark({ account }: { readonly account: Account }) {
  if (account.kind === undefined) return <span aria-hidden="true" className={styles.markLoading} />;
  return <ProviderMark kind={account.kind as KindName} name={account.name} size="16px" />;
}

/** A thinking level as signal bars: one for each level that the model has, filled up to the one in use. */
export function LevelBars({ level, levels }: { readonly level: string; readonly levels: readonly string[] }) {
  const at = levels.indexOf(level);
  const step = 9 / Math.max(1, levels.length - 1);
  return (
    <svg
      aria-hidden="true"
      className={styles.bars}
      data-loom-bars={at + 1}
      height="12"
      viewBox={`0 0 ${levels.length * 4 - 1.5} 12`}
      width={levels.length * 4 - 1.5}
    >
      {levels.map((each, i) => (
        <rect data-filled={i <= at || undefined} height={3 + i * step} key={each} rx="1" width="2.5" x={i * 4} y={9 - i * step} />
      ))}
    </svg>
  );
}
