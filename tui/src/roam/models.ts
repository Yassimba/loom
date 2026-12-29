import { until } from '@earendil-works/pi-roam/v1';
import { THINKING_LEVELS } from '@earendil-works/pi-roam/v1/harness';
import { BUILT_IN_PROVIDERS, SessionModels } from '@earendil-works/pi-roam/v1/providers';
import { line } from '../tui/text.ts';
import type { Client, Detail, Draft, ModelEntry, ModelFacts } from '../types.ts';
import { preferences, rememberThinking } from './preferences.ts';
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

/** The level Roam runs a choice of `level` at: the next higher one the model has, else its highest. */
export function runsAt(level: string, levels: ModelEntry['thinkingLevels']) {
  const asked = THINKING_LEVELS.findIndex((each) => each === level);
  return levels.find((each) => THINKING_LEVELS.indexOf(each) >= asked) ?? levels.at(-1) ?? 'off';
}

/** What the footer shows of the session's model, or nothing while it has none or it is no longer offered. */
export async function modelFacts(c: Client, d: Detail | Draft): Promise<ModelFacts | undefined> {
  const entries = await models(c, d);
  const entry = entries.find((row) => row.key === d.model);
  if (!entry) return;
  return {
    model: entry.model,
    provider: entry.providerName,
    piProvider: piProviders(entries).get(entry.provider)!,
    providers: new Set(entries.map((row) => row.provider)).size,
    thinkingLevels: entry.thinkingLevels,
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

export async function cycleThinking(c: Client, d: Detail | Draft): Promise<void> {
  const entry = await offered(c, d, d.model);
  const levels = entry.thinkingLevels;
  if (levels.length < 2) throw Error(`${d.model} has no other thinking level.`);
  await select(c, d, entry, levels[(levels.indexOf(runsAt(d.thinking, levels)) + 1) % levels.length]);
}

export async function setThinking(c: Client, d: Detail | Draft, level: string): Promise<void> {
  const entry = await offered(c, d, d.model);
  if (!entry.thinkingLevels.some((each) => each === level))
    throw Error(`${entry.model} has these thinking levels: ${entry.thinkingLevels.join(', ')}`);
  await select(c, d, entry, level);
}

export function saveThinking(d: Detail | Draft) {
  rememberThinking(d.model, d.thinking);
}

async function select(
  c: Client,
  d: Detail | Draft,
  entry: ModelEntry,
  requested = preferences().thinking[entry.key] ?? d.thinking,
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
