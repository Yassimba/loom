// Rules for the model picker, without Pi or React.

export type Info = { readonly model: string; readonly name: string; readonly reasoning: boolean; readonly thinkingLevels: readonly string[] };
export type Provider = { readonly provider: string; readonly name: string; readonly providerName: string; readonly models: readonly Info[] };

/** `badge` tells accounts with the same name apart. `undefined` when the name is the only one. */
export type Account = { readonly id: string; readonly name: string; readonly label: string; readonly badge: number | undefined; readonly maker: string };
export type Model<I extends Info = Info> = { readonly key: string; readonly account: Account; readonly info: I };

/** What the picker remembers for a person: starred models in order, and the thinking level last used with each model. */
export type Memory = { readonly favorites: readonly string[]; readonly levels: Readonly<Record<string, string>> };

export const FAVORITES_MAX = 100;
const DEFAULT_LEVEL = "medium";
const LEVELS = ["off", "minimal", "low", "medium", "high", "xhigh", "max"];

export const keyOf = (choice: { readonly provider: string; readonly model: string }): string => `${choice.provider}/${choice.model}`;

/** Lists every model, by account and then by name. Accounts sort by age, so a badge keeps its number. */
export function modelsOf<I extends Info>(rows: readonly (Omit<Provider, "models"> & { readonly models: readonly I[] })[]): readonly Model<I>[] {
  const used = rows.filter((row) => row.models.length > 0).sort((a, b) => (a.provider < b.provider ? -1 : 1));
  return used.flatMap((row) => {
    const same = used.filter((other) => other.name === row.name);
    const badge = same.length > 1 ? same.indexOf(row) + 1 : undefined;
    const label = badge === undefined ? row.name : `${row.name} (${badge})`;
    const account: Account = { id: row.provider, name: row.name, label, badge, maker: row.providerName };
    return row.models
      .toSorted((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
      .map((info) => ({ key: keyOf({ provider: row.provider, model: info.model }), account, info }));
  });
}

export function accountsOf(models: readonly Model[]): readonly Account[] {
  return [...new Set(models.map((model) => model.account))];
}

const words = (text: string): string =>
  text
    .normalize("NFKD")
    .toLowerCase()
    .replace(/\p{M}/gu, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

/** Finds models that match every word of `query`: "gpt 5.2", "GPT-5-2" and "opus56" all work. Names that start with it come first. */
export function found<M extends Model>(models: readonly M[], query: string): readonly M[] {
  const terms = query.split(/\s+/).map(words).filter(Boolean);
  if (terms.length === 0) return models;
  const hits = models.filter(({ account, info }) => {
    const texts = [info.name, info.model, account.label, account.maker].map(words);
    return terms.every((term) => texts.some((text) => text.includes(term) || (/\D/.test(term) && text.replaceAll(" ", "").includes(term.replaceAll(" ", "")))));
  });
  const starts = (model: M) => words(model.info.name).startsWith(terms.join(" "));
  return [...hits.filter(starts), ...hits.filter((model) => !starts(model))];
}

export const favoritesOf = <M extends Model>(models: readonly M[], { favorites }: Memory): readonly M[] =>
  favorites.flatMap((key) => models.find((model) => model.key === key) ?? []);

export function starred(memory: Memory, key: string): Memory {
  const { favorites } = memory;
  const next = favorites.includes(key) ? favorites.filter((each) => each !== key) : [...favorites, key].slice(-FAVORITES_MAX);
  return { ...memory, favorites: next };
}

export const withLevel = (memory: Memory, key: string, level: string): Memory => ({ ...memory, levels: { ...memory.levels, [key]: level } });

/** The level that `asked` runs at: the same one, else the next higher one the model has, else its highest. This is Pi's own rule. */
export function runsAt(asked: string, levels: readonly string[]): string {
  const at = LEVELS.indexOf(asked);
  return levels.find((level) => LEVELS.indexOf(level) >= at) ?? levels.at(-1) ?? "off";
}

/** The level a model starts with: the one last used with it, else medium. */
export function startLevel(memory: Memory, { key, info }: Model): string {
  const last = memory.levels[key];
  return runsAt(last !== undefined && LEVELS.includes(last) ? last : DEFAULT_LEVEL, info.thinkingLevels);
}

export const hasLevels = ({ info }: Model): boolean => info.reasoning && info.thinkingLevels.length > 1;

/** Leaves out "Claude" where Anthropic's logo stands beside the name. */
export const shortName = ({ account, info }: Model): string => (account.maker === "Anthropic" ? info.name.replace(/^Claude (?=\S)/, "") : info.name);
