import { NEWS, type News, STEPS, type StepId } from "./features.ts";

/** `seen` is null for someone who never opened the guide. */
export type Progress = { readonly done: readonly string[]; readonly seen: readonly string[] | null };

type On = (plugin: string) => boolean;

export const stepsFor = (on: On) => STEPS.filter((it) => on(it.plugin));

export const newsFor = (on: On, owner: boolean, news: readonly News[] = NEWS) => news.filter((it) => on(it.plugin) && (owner || !it.owner));

/** Someone new to Loom has no news: everything is new to them. */
export const unseen = <T extends { readonly id: string }>(news: readonly T[], seen: Progress["seen"]) =>
  seen === null ? [] : news.filter(({ id }) => !seen.includes(id));

export const withSeen = ({ done, seen }: Progress): Progress => ({ done, seen: [...new Set([...(seen ?? []), ...NEWS.map(({ id }) => id)])] });

export const withDone = ({ done, seen }: Progress, step: StepId): Progress => ({ done: [...new Set([...done, step])], seen });

export const nextStep = (on: On, done: readonly string[]) => stepsFor(on).find(({ id }) => !done.includes(id));
