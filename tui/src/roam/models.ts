import { until } from '@earendil-works/pi-roam/v1';
import type { Api, Model } from '@earendil-works/pi-ai';
import { THINKING_LEVELS, type ThinkingLevel } from '@earendil-works/pi-roam/v1/harness';
import { BUILT_IN_PROVIDERS, SessionModels } from '@earendil-works/pi-roam/v1/providers';
import { resolveModelScopeFromModels, SettingsManager } from '../pi.ts';
import { line } from '../text.ts';
import type { Client, Detail, Draft, ModelEntry } from '../types.ts';
import { agentOf, isDraft, placeOf, read, valueOnce } from './things.ts';

// Roam has no public list of a provider's models, so use the one its own picker reads. Load it when needed: if
// Roam moves this file, only the model list breaks.
const providerModels = async () =>
  (await import('../../node_modules/@earendil-works/pi-roam/dist/plugins/providers/own.js'))
    .ModelProviderModels;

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
            // Older Roam versions send no levels.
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

export type LoomModel = Model<Api> & { key: string; levels: ModelEntry['thinkingLevels'] };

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

export function piScope(
  models: LoomModel[],
  patterns = SettingsManager.create(process.cwd()).getEnabledModels() ?? [],
): LoomModel[] {
  // Pi calls ChatGPT `openai-codex`. In Roam it may be part of the OpenAI provider.
  const codex = models.some((model) => model.provider === 'openai-codex');
  const known = codex ? patterns : patterns.map((pattern) => pattern.replace(/^openai-codex\//, 'openai/'));
  return resolveModelScopeFromModels(known, models).scopedModels.map(({ model }) => model as LoomModel);
}

export function runsAt(level: string, levels: ModelEntry['thinkingLevels']): ThinkingLevel {
  const asked = THINKING_LEVELS.findIndex((each) => each === level);
  return levels.find((each) => THINKING_LEVELS.indexOf(each) >= asked) ?? levels.at(-1) ?? 'off';
}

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
