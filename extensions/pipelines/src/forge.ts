// What the page needs from a place that hosts repositories. GitLab and GitHub each say it their own way.

/** `allowed`: it failed, and that is fine. `waiting`: it did not start yet. */
export type State = "passed" | "failed" | "allowed" | "running" | "waiting" | "skipped";
/** Why a change can or can't be merged. */
export type Merge = "ready" | "conflict" | "rebase" | "threads" | "approval" | "checking" | "blocked";

export type Job = {
  readonly id: string;
  readonly name: string;
  readonly url: string;
  readonly state: State;
  readonly seconds: number;
  readonly startedAt: number;
};
export type Stage = { readonly name: string; readonly jobs: readonly Job[] };
export type Pipeline = { readonly url: string; readonly startedAt: number; readonly stages: readonly Stage[] };
/** A run in the history of a repository. `pipeline` is what `pipeline()` takes. */
export type Run = { readonly id: string; readonly pipeline: string; readonly state: State; readonly ref: string; readonly at: number };

export type RepoInfo = { readonly path: string; readonly url: string; readonly main: string; readonly canPush: boolean; readonly pushedAt: number };
export type ForgeChange = {
  readonly repo: string;
  readonly number: number;
  readonly title: string;
  readonly url: string;
  readonly branch: string;
  readonly target: string;
  readonly author: string;
  readonly login: string;
  readonly bot: boolean;
  readonly draft: boolean;
  readonly merge: Merge;
  readonly head: string;
  readonly pipeline: string;
  readonly state: State | "none";
  readonly failedJob: string;
  readonly updatedAt: number;
};

export type Forge = {
  /** The name you are signed in with, and those of `paths` you can read. Fails when you are not signed in. */
  repos(paths: readonly string[]): Promise<{ readonly login: string; readonly repos: RepoInfo[] }>;
  /** Every run since `since`: `found` gets them as they come in. */
  history(repos: readonly string[], since: number, found: (repo: string, runs: readonly Run[]) => void): Promise<void>;
  /** The runs that changed since `since`. */
  recent(repos: readonly RepoInfo[], since: number): Promise<Map<string, Run[]>>;
  /** Your open changes, and those that wait for your review. It can give those outside `paths` too. */
  mine(paths: readonly string[]): Promise<{ readonly authored: ForgeChange[]; readonly review: ForgeChange[] }>;
  open(repos: readonly string[]): Promise<ForgeChange[]>;
  pipeline(repo: string, pipeline: string): Promise<Pipeline>;
  log(repo: string, job: string): Promise<string>;
  merge(change: ForgeChange): Promise<void>;
  rebase(change: ForgeChange): Promise<void>;
  /** Runs the failed jobs of a pipeline again. */
  retry(repo: string, pipeline: string): Promise<void>;
};

export const time = (text: string | null | undefined) => (text ? Date.parse(text) || 0 : 0);

export function groupsOf<T>(items: readonly T[], size: number): T[][] {
  return Array.from({ length: Math.ceil(items.length / size) }, (_, at) => items.slice(at * size, (at + 1) * size));
}

/** Does `act` for each item, at most `width` at a time. */
export async function each<T, R>(items: readonly T[], width: number, act: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  const work = async () => {
    for (let at = next++; at < items.length; at = next++) results[at] = await act(items[at] as T);
  };
  await Promise.all(Array.from({ length: Math.min(width, items.length) }, work));
  return results;
}
