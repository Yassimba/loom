import { listOf, obj, plugin, Server, str, until } from '@earendil-works/pi-roam/v1';
import { THINKING_LEVELS } from '@earendil-works/pi-roam/v1/harness';
import {
  ModelInfo,
  ModelsRefreshedAt,
  ProviderId,
  SessionModels,
} from '@earendil-works/pi-roam/v1/providers';
import type { Client, Detail, Draft, ModelEntry, ModelFacts } from '../types.ts';
import { preferences, rememberThinking } from './preferences.ts';
import { agentOf, inProject, isDraft, placeOf, read, valueOnce } from './things.ts';

// SessionModels.list is worker-only. This is the Roam 1.10 picker wire contract.
const ModelProviderModels = plugin('pi.providers').remote('model-provider-models', {
  version: 1,
  params: { provider: ProviderId },
  hostAddress: () => Server(),
  admission: obj({}),
  state: { providerName: str(), refreshedAt: ModelsRefreshedAt, defined: str(), models: listOf(ModelInfo) },
});

/** The models this session may use. */
export async function models(c: Client, d: Detail | Draft): Promise<ModelEntry[]> {
  inProject(d);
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
            const { rows } = await valueOnce(c, source.models);
            const providerName = await valueOnce(c, source.providerName);
            return rows.map(({ model, name, reasoning, contextWindow }) => ({
              key: `${provider}/${model}`,
              provider,
              providerName,
              model,
              name,
              reasoning,
              contextWindow,
            }));
          }),
        ),
      );
      return groups.flat();
    },
  );
}

/** What the footer shows of the session's model, or nothing while it has none or it is no longer offered. */
export async function modelFacts(c: Client, d: Detail | Draft): Promise<ModelFacts | undefined> {
  const entries = await models(c, d);
  const entry = entries.find((row) => row.key === d.model);
  if (!entry) return;
  return {
    model: entry.model,
    provider: entry.providerName,
    providers: new Set(entries.map((row) => row.provider)).size,
    reasoning: entry.reasoning,
    contextWindow: entry.contextWindow,
  };
}

async function offered(c: Client, d: Detail | Draft, key: string) {
  const entry = (await models(c, d)).find((row) => row.key === key);
  if (!entry) throw Error(`Model not offered: ${key}`);
  return entry;
}

export async function setModel(c: Client, d: Detail | Draft, model: string): Promise<void> {
  await select(c, d, await offered(c, d, model));
}

/** Moves to the next of `entries` in `scope`, or of all of them when the scope is empty or none of it is offered. */
export async function cycleModel(
  c: Client,
  d: Detail | Draft,
  entries: ModelEntry[],
  step: 1 | -1,
  scope: string[],
): Promise<void> {
  const byKey = new Map(entries.map((row) => [row.key, row]));
  const scoped = scope.map((key) => byKey.get(key)).filter((row) => row !== undefined);
  const choices = scoped.length ? scoped : entries;
  if (!choices.length) throw Error('No models available to cycle.');
  const index = choices.findIndex((row) => row.key === d.model);
  const start = index < 0 && step === -1 ? 0 : index;
  const next = choices[(start + step + choices.length) % choices.length];
  if (next.key !== d.model) await select(c, d, next);
}

// Roam exposes only the reasoning flag to clients, so follow its picker's level list.
async function thinkingModel(c: Client, d: Detail | Draft) {
  const entry = await offered(c, d, d.model);
  if (!entry.reasoning) throw Error(`${d.model} does not support thinking.`);
  return entry;
}

export async function cycleThinking(c: Client, d: Detail | Draft): Promise<void> {
  const entry = await thinkingModel(c, d);
  const index = THINKING_LEVELS.findIndex((level) => level === d.thinking);
  await select(c, d, entry, THINKING_LEVELS[(index + 1) % THINKING_LEVELS.length]);
}

export async function setThinking(c: Client, d: Detail | Draft, level: string): Promise<void> {
  if (!THINKING_LEVELS.some((known) => known === level)) throw Error(`Unknown thinking level: ${level}`);
  await select(c, d, await thinkingModel(c, d), level);
}

export async function saveThinking(c: Client, d: Detail | Draft): Promise<void> {
  await thinkingModel(c, d);
  rememberThinking(d.model, d.thinking);
}

async function select(
  c: Client,
  d: Detail | Draft,
  entry: ModelEntry,
  requested = preferences().thinking[entry.key] ?? d.thinking,
) {
  const thinking = entry.reasoning ? (THINKING_LEVELS.find((level) => level === requested) ?? 'off') : 'off';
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
