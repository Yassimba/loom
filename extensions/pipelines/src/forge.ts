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

/** Runs `gh` or `glab` and gives what it printed. */
export type RunTool = (tool: "gh" | "glab", args: readonly string[]) => Promise<string>;

export type Forge = {
  readonly tool: "gh" | "glab";
  /** The name you are signed in with. Fails when you are not. */
  login(): Promise<string>;
  /** Those of `paths` you can read. */
  repos(paths: readonly string[]): Promise<RepoInfo[]>;
  /** Every run since `since`: `found` gets them as they come in, `whole` with the last of a repository. */
  history(repos: readonly string[], since: number, found: (repo: string, runs: readonly Run[], whole: boolean) => void): Promise<void>;
  /** The runs that changed since `since`. */
  recent(repos: readonly RepoInfo[], since: number): Promise<Map<string, Run[]>>;
  /** Your open changes, and those that wait for your review. */
  mine(): Promise<{ readonly authored: ForgeChange[]; readonly review: ForgeChange[] }>;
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
