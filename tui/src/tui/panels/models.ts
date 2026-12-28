import { Text } from '@earendil-works/pi-tui';
import { BUILT_IN_PROVIDERS } from '@earendil-works/pi-roam/v1/providers';
import type { ModelEntry } from '../../types.ts';
import type { Panel } from './panel.ts';
import { line } from '../text.ts';
import {
  findExactModelReferenceMatch,
  ModelSelectorComponent,
  resolveModelScopeFromModels,
  ScopedModelsSelectorComponent,
  SettingsManager,
  theme,
} from '../pi.ts';

type PiModel = ConstructorParameters<typeof ScopedModelsSelectorComponent>[0]['allModels'][number];

function piModels(entries: ModelEntry[]) {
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
  const models = entries.map(
    (entry) =>
      // Pi's pickers and resolver take whole Pi models and read only these members.
      ({ provider: names.get(entry.provider)!, id: line(entry.model), name: line(entry.name) }) as PiModel,
  );
  const pi = (model: PiModel) => `${model.provider}/${model.id}`;
  const byKey = new Map(entries.map((entry, i) => [entry.key, models[i]]));
  const keys = new Map(entries.map((entry, i) => [pi(models[i]), entry.key]));
  return {
    models,
    model: (key: string) => byKey.get(key),
    key: (model: PiModel) => keys.get(pi(model))!,
    toPi: (key: string) => (byKey.has(key) ? pi(byKey.get(key)!) : key),
    toKey: (id: string) => keys.get(id) ?? id,
  };
}

/** What `/model` completes to: the name Pi knows each model by. */
export function modelNames(entries: ModelEntry[]) {
  const { model } = piModels(entries);
  return entries.map((entry) => {
    const { provider, id } = model(entry.key)!;
    return { value: `${provider}/${id}`, label: id, description: provider };
  });
}

/** The models scoped in Pi's own settings, as keys of `entries`: Loom's scope until one is saved in Loom. */
export function piScope(
  entries: ModelEntry[],
  patterns = SettingsManager.create(process.cwd()).getEnabledModels() ?? [],
): string[] {
  const { models, key } = piModels(entries);
  // Pi signs in to ChatGPT as `openai-codex`; in Roam that may be a sign-in of the OpenAI provider instead.
  const codex = models.some((model) => model.provider === 'openai-codex');
  const known = codex ? patterns : patterns.map((pattern) => pattern.replace(/^openai-codex\//, 'openai/'));
  return resolveModelScopeFromModels(known, models).scopedModels.map((scoped) => key(scoped.model));
}

/** Pi's `/model`: an exact name is taken at once, anything else opens the picker. Answers the chosen key. */
export async function chooseModel(
  entries: ModelEntry[],
  current: string,
  scope: string[],
  search: string,
  show: Panel,
): Promise<string | undefined> {
  const { models, model, key } = piModels(entries);
  const scoped = scope.map(model).filter((found) => found !== undefined);
  const exact = search && findExactModelReferenceMatch(search, scoped.length ? scoped : models);
  if (exact) return key(exact);
  const runtime = {
    getAvailableSnapshot: () => models,
    getModel: (provider: string, id: string) => models.find((m) => m.provider === provider && m.id === id),
    getError: () => undefined,
    refresh: async () => ({ aborted: false, errors: new Map() }),
  };
  const chosen = await show<PiModel>((tui, finish) => {
    const picker = new ModelSelectorComponent(
      tui,
      model(current),
      // Pi's picker takes its whole model runtime and calls only the members given above.
      runtime as never,
      scoped.map((each) => ({ model: each })),
      finish,
      () => finish(),
      search,
    );
    // Without a scope Pi's third row says to use /login, which Loom does not have.
    if (!scoped.length)
      picker.children[2] = new Text(
        theme.fg('warning', 'Showing the models this Roam session may use.'),
        0,
        0,
      );
    return picker;
  });
  return chosen && key(chosen);
}

/**
 * Pi's `/scoped-models`: which models Ctrl+P cycles through, and in what order. `change` hears every edit, `save` a
 * scope to keep for later runs. An empty scope means every model.
 */
export async function scopeModels(
  entries: ModelEntry[],
  scope: string[],
  show: Panel,
  change: (scope: string[]) => void,
  save: (scope: string[]) => void,
): Promise<void> {
  const { models, toPi, toKey } = piModels(entries);
  const keys = (ids: string[] | null) => (ids ?? []).map(toKey);
  await show((_, finish) => {
    return new ScopedModelsSelectorComponent(
      { allModels: models, enabledModelIds: scope.length ? scope.map(toPi) : null },
      {
        onChange: (ids) => change(keys(ids)),
        onPersist: (ids) => save(keys(ids)),
        onCancel: () => finish(),
      },
    );
  });
}
