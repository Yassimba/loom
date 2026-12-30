import { until } from '@earendil-works/pi-roam/v1';
import type { Api, Model } from '@earendil-works/pi-ai';
import { THINKING_LEVELS, type ThinkingLevel } from '@earendil-works/pi-roam/v1/harness';
import { BUILT_IN_PROVIDERS, SessionModels } from '@earendil-works/pi-roam/v1/providers';
import { resolveModelScopeFromModels, SettingsManager } from '../pi.ts';
import { line } from '../text.ts';
import type { Client, Detail, Draft, ModelEntry } from '../types.ts';
import { agentOf, isDraft, placeOf, read, valueOnce } from './things.ts';

// Roam offers clients no public list of a provider's models, so use the one its own picker reads. Loaded when
// needed: a Roam that moves it costs the model list, not the client.
const providerModels = async () =>
  (await import('../../node_modules/@earendil-works/pi-roam/dist/plugins/providers/own.js'))
    .ModelProviderModels;

/** The models this session may use. */
export async function models(c: Client, d: Detail | Draft): Promise<ModelEntry[]> {
  const ModelProviderModels = await providerModels();
  return read(
    c,
    SessionModels,
    { workspace: placeOf(d), agents: isDraft(d) ? 'new' : 'own' },
    async (ref) => {
      await until(ref.complete, Boolean, c.ctx);
      const providers = await valueOnce(c, ref.providers);
      const groups = await Promise.all(
        providers.map((provider) =>
          read(c, ModelProviderModels, { provider }, async (source) => {
            const providerName = await valueOnce(c, source.providerName);
            const { rows } = await valueOnce(c, source.models);
            // An older Roam says no levels.
            return rows.map(({ model, name, thinkingLevels = ['off'], contextWindow }) => ({
              key: `${provider}/${model}`,
              provider,
              providerName,
              model,
              name,
              thinkingLevels,
              contextWindow,
            }));
          }),
        ),
      );
      return groups.flat();
    },
  );
}

/** What Pi calls the providers of these models, by Roam's ids for them. */
export function piProviders(entries: ModelEntry[]) {
  const names = new Map<string, string>();
  for (const { provider, providerName } of entries) {
    if (names.has(provider)) continue;
    const known = BUILT_IN_PROVIDERS.find(({ name }) => name === providerName)?.providerType;
    const base =
      known ??
      line(providerName)
        .trim()
        .toLowerCase()
        .replace(/[\s/]+/g, '-');
    const taken = new Set(names.values());
    let name = base;
    for (let n = 2; taken.has(name); n++) name = `${base}-${n}`;
    names.set(provider, name);
  }
  return names;
}

/** A model as Pi's pickers, footer and extensions read one. Roam keeps the rest, such as its address, to itself. */
export type LoomModel = Model<Api> & { key: string; levels: ModelEntry['thinkingLevels'] };

/** The models this session may use, as Pi's own. */
export async function piModels(c: Client, d: Detail | Draft): Promise<LoomModel[]> {
  const entries = await models(c, d);
  const names = piProviders(entries);
  return entries.map((entry) => ({
    key: entry.key,
    levels: entry.thinkingLevels,
    id: line(entry.model),
    name: line(entry.name),
    provider: names.get(entry.provider)!,
    api: 'roam',
    baseUrl: '',
    input: ['text', 'image'],
    reasoning: entry.thinkingLevels.length > 1,
    contextWindow: entry.contextWindow,
    maxTokens: 0,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
  }));
}

/** The models scoped in Pi's own settings: Loom's scope until one is saved in Loom. */
export function piScope(
  models: LoomModel[],
  patterns = SettingsManager.create(process.cwd()).getEnabledModels() ?? [],
): LoomModel[] {
  // Pi signs in to ChatGPT as `openai-codex`; in Roam that may be a sign-in of the OpenAI provider instead.
  const codex = models.some((model) => model.provider === 'openai-codex');
  const known = codex ? patterns : patterns.map((pattern) => pattern.replace(/^openai-codex\//, 'openai/'));
  return resolveModelScopeFromModels(known, models).scopedModels.map(({ model }) => model as LoomModel);
}

/** The level Roam runs a choice of `level` at: the next higher one the model has, else its highest. */
export function runsAt(level: string, levels: ModelEntry['thinkingLevels']): ThinkingLevel {
  const asked = THINKING_LEVELS.findIndex((each) => each === level);
  return levels.find((each) => THINKING_LEVELS.indexOf(each) >= asked) ?? levels.at(-1) ?? 'off';
}

/** The level a session runs at now. */
export const thinkingOf = (d: Detail | Draft, model: LoomModel | undefined) =>
  runsAt(d.thinking, model?.levels ?? ['off']);

export async function setModel(c: Client, d: Detail | Draft, { key }: LoomModel, thinking: string) {
  const [provider, ...model] = key.split('/');
  await select(
    c,
    d,
    { key, provider, model: model.join('/') } as Pick<ModelEntry, 'key' | 'provider' | 'model'>,
    thinking,
  );
}

async function select(
  c: Client,
  d: Detail | Draft,
  entry: Pick<ModelEntry, 'key' | 'provider' | 'model'>,
  requested: string,
) {
  // Kept as chosen, for the next model that has it. Roam runs this one at the nearest level.
  const thinking = THINKING_LEVELS.find((level) => level === requested) ?? 'off';
  if (isDraft(d)) {
    d.picked = { provider: entry.provider, model: entry.model, thinking };
    d.model = entry.key;
    d.thinking = thinking;
    return;
  }
  await agentOf(c, d.session, async (ref) => {
    if (!ref.setModel) throw Error('You cannot change this session’s model.');
    await ref.setModel(
      { conversation: d.conversation, model: { provider: entry.provider, model: entry.model, thinking } },
      c.ctx,
    );
  });
}
