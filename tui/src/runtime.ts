import type { ConversationKey } from '@earendil-works/pi-roam/v1/harness';
import { fill } from './events.ts';
import { readExtensions } from './extensions.ts';
import type { Link } from './link.ts';
import {
  type AgentSessionRuntime,
  createAgentSessionFromServices,
  createAgentSessionRuntime,
  createAgentSessionServices,
  getAgentDir,
  type InlineExtension,
  ModelRuntime,
  SessionManager,
  SettingsManager,
} from './pi.ts';
import { type LoomModel, piModels, piScope, thinkingOf } from './roam/models.ts';
import { prefer, preferences } from './roam/preferences.ts';
import { detail, draftBeside, draftHere, draftScratch } from './roam/sessions.ts';
import { RoamSession, type Voice } from './session.ts';
import type { Detail, Draft, Session } from './types.ts';

type Inside = {
  emitBeforeSwitch(reason: 'new' | 'resume', target?: string): Promise<{ cancelled: boolean }>;
  teardownCurrent(reason: 'new' | 'resume', target?: string): Promise<void>;
  apply(result: object): void;
  finishSessionReplacement(withSession?: unknown): Promise<void>;
};
type NewSession = NonNullable<Parameters<AgentSessionRuntime['newSession']>[0]>;

export const pathOf = (session: Session | undefined) => session && `roam:${session.id}`;

export class Sessions {
  readonly #link: Link;
  readonly #cwd: string;
  readonly #voice: Voice;
  readonly own: InlineExtension[];
  #read: InlineExtension[] = [];
  #models!: ModelRuntime;
  #next!: RoamSession;
  #replacing: Promise<unknown> = Promise.resolve();
  runtime!: AgentSessionRuntime;

  constructor(link: Link, cwd: string, voice: Voice, own: InlineExtension[]) {
    this.#link = link;
    this.#cwd = cwd;
    this.#voice = voice;
    this.own = own;
  }

  current!: RoamSession;
  readonly #kept = new Map<string, string>();

  giveBack(text: string, from: RoamSession, show: (text: string) => void) {
    if (from === this.current) show(text);
    else if (from.id) this.#kept.set(from.id, text);
  }

  async readExtensions() {
    this.#read = await readExtensions(this.#link.elsewhere ? undefined : () => this.#link.client);
  }

  async start(first: Draft | Session) {
    [this.#models] = await Promise.all([this.#modelRuntime(), this.readExtensions()]);
    this.#next = await this.#load(first);
    const cwd = this.#next.file.getCwd();
    this.runtime = await createAgentSessionRuntime(() => this.#make(), {
      cwd,
      agentDir: getAgentDir(),
      sessionManager: this.#next.file,
    });
    const inside = this.runtime as unknown as Inside;
    Object.assign(this.runtime, {
      newSession: (options: NewSession = {}) => this.#startNew(inside, options),
      switchSession: async () => {
        throw Error('Loom cannot open Pi’s session files. Type /resume to choose a session.');
      },
      fork: async () => {
        throw Error('Pi Roam cannot fork a session.');
      },
      importFromJsonl: async () => {
        throw Error('Pi Roam cannot import session files.');
      },
    });
    return this.runtime;
  }

  open(target: Draft | Session, subagent?: ConversationKey, reason: 'new' | 'resume' = 'resume') {
    return this.#replace(this.runtime as unknown as Inside, reason, () => this.#load(target, subagent));
  }

  async #startNew(inside: Inside, { setup, withSession }: NewSession) {
    if (setup) throw Error('newSession({ setup }) does not work here, because Pi Roam takes no session files.');
    return this.#replace(inside, 'new', async () => this.#load(await this.draft()), withSession);
  }

  fresh(orGlobal = false): Promise<Draft> {
    const { client, elsewhere } = this.#link;
    return elsewhere ? draftScratch(client) : draftHere(client, this.#cwd, orGlobal);
  }

  async draft(): Promise<Draft> {
    const { client } = this.#link;
    const { current } = this;
    if (!current?.session) return this.fresh();
    return draftBeside(client, current.session.id).catch(() => this.fresh());
  }

  #replace(
    inside: Inside,
    reason: 'new' | 'resume',
    load: () => Promise<RoamSession>,
    withSession?: unknown,
  ): Promise<{ cancelled: boolean }> {
    const done = this.#replacing.then(async () => {
      const next = await load();
      const path = pathOf(next.session);
      const { cancelled } = await inside.emitBeforeSwitch(reason, path);
      if (cancelled) {
        next.close();
        return { cancelled };
      }
      const previousSessionFile = pathOf(this.current.session);
      // Pi would stop the agent of the session it leaves. Here that agent must keep working.
      this.runtime.session.abort = async () => {};
      await inside.teardownCurrent(reason, path);
      this.#next = next;
      inside.apply(await this.#make({ type: 'session_start', reason, previousSessionFile }));
      await inside.finishSessionReplacement(withSession);
      const kept = this.#kept.get(next.id ?? '');
      if (kept) this.#voice.giveBack(kept, next);
      this.#kept.delete(next.id ?? '');
      return { cancelled: false };
    });
    this.#replacing = done.catch(() => {});
    return done;
  }

  async #load(target: Draft | Session, subagent?: ConversationKey): Promise<RoamSession> {
    const { client } = this.#link;
    const session = 'place' in target ? undefined : target;
    const details: Detail | Draft = 'place' in target ? target : await detail(client, target.id, subagent);
    const models = await piModels(client, details).catch(() => []);
    const favourite = preferences().model ?? this.current?.model()?.key;
    if ('place' in details && !details.model && models.some(({ key }) => key === favourite)) {
      const [provider, ...model] = favourite!.split('/');
      const thinking = preferences().thinking[favourite!] ?? details.thinking;
      Object.assign(details, { model: favourite, thinking });
      details.picked = { provider, model: model.join('/'), thinking } as Draft['picked'];
    }
    const file = SessionManager.inMemory(folderOf(details) || this.#cwd);
    const opened = new RoamSession(this.#link, this.#voice, { session, subagent, details, models, file });
    file.getSessionFile = () => pathOf(opened.session);
    file.getSessionId = () => opened.id ?? '';
    file.getCwd = () => folderOf(opened.details) || this.#cwd;
    // Pi would show only what the model still sees. Show the whole conversation.
    file.buildContextEntries = () => file.getBranch();
    if (session?.name) file.appendSessionInfo(session.name);
    await opened.locate();
    await opened.open((now, chat) => fill(file, now.said, chat.pictured));
    return opened;
  }

  async #make(sessionStartEvent?: Parameters<typeof createAgentSessionFromServices>[0]['sessionStartEvent']) {
    const next = this.#next;
    const cwd = next.file.getCwd();
    const settings = this.#settings(next, cwd);
    const services = await createAgentSessionServices({
      cwd,
      agentDir: getAgentDir(),
      settingsManager: settings,
      modelRuntime: this.#models,
      resourceLoaderOptions: {
        noExtensions: true,
        noSkills: true,
        noPromptTemplates: true,
        noContextFiles: true,
        extensionFactories: this.factories(),
      },
    });
    const source = (name: string) => ({ name, path: name, source: 'auto', scope: 'user' }) as never;
    Object.assign(services.resourceLoader, {
      getSkills: () => ({
        skills: next.skills.map((skill) => ({
          ...skill,
          filePath: skill.name,
          sourceInfo: source(skill.name),
        })),
        diagnostics: [],
      }),
      getPrompts: () => ({
        prompts: next.templates.map((each) => ({
          ...each,
          filePath: each.name,
          content: '',
          sourceInfo: source(each.name),
        })),
        diagnostics: [],
      }),
    });
    const model = next.models.find(({ key }) => key === next.details.model);
    this.#offered = next.models;
    const scope = scopeOf(next.models);
    const made = await createAgentSessionFromServices({
      services,
      sessionManager: next.file,
      sessionStartEvent,
      model,
      thinkingLevel: thinkingOf(next.details, model),
      scopedModels: scope.map((each) => ({ model: each })),
      noTools: 'all',
    });
    // Otherwise Pi picks a model that Roam doesn't know.
    if (!model) Object.assign(made.session.agent.state, { model: undefined });
    next.attach(made.session);
    this.current = next;
    return { ...made, services, diagnostics: services.diagnostics, modelFallbackMessage: undefined };
  }

  factories(): InlineExtension[] {
    return [...this.own, ...this.#read];
  }

  #offered: LoomModel[] = [];

  async #modelRuntime() {
    const models = await ModelRuntime.create({ modelsPath: null, refreshOnCreate: false });
    const named = (provider: string, id: string) =>
      this.#offered.find((model) => model.provider === provider && model.id === id);
    return Object.assign(models, {
      getAvailableSnapshot: () => this.#offered,
      getAvailable: async () => this.#offered,
      getModels: () => this.#offered,
      getModel: named,
      getPhysicalModel: named,
      hasConfiguredAuth: () => true,
      checkAuth: async () => ({ source: 'Pi Roam' }),
      isUsingOAuth: () => false,
      isUsingSubscription: () => false,
      getError: () => undefined,
      refresh: async () => ({ aborted: false, errors: new Map() }),
    }) as unknown as ModelRuntime;
  }

  #settings(session: RoamSession, cwd: string) {
    const settings = SettingsManager.create(cwd, getAgentDir());
    const { models } = session;
    const model = (provider: string, id: string) =>
      models.find((each) => each.provider === provider && each.id === id);
    const favourite = () => models.find(({ key }) => key === preferences().model);
    const { getModelThinkingLevel } = settings;
    return Object.assign(settings, {
      setEnabledModels(names: string[] | undefined) {
        const keys = names?.map(
          (name) => models.find((each) => `${each.provider}/${each.id}` === name)?.key ?? name,
        );
        prefer({ scope: keys ?? [] });
      },
      getEnabledModels: () => {
        const scope = scopeOf(models);
        return scope.length ? scope.map((each) => `${each.provider}/${each.id}`) : undefined;
      },
      getDefaultProvider: () => favourite()?.provider,
      getDefaultModel: () => favourite()?.id,
      setDefaultModelAndProvider: (provider: string, id: string) =>
        prefer({ model: model(provider, id)?.key }),
      getModelThinkingLevel: (provider: string, id: string) =>
        preferences().thinking[model(provider, id)?.key ?? ''] ??
        getModelThinkingLevel.call(settings, provider, id),
      setDefaultThinkingLevel(level: string) {
        const key = session.model()?.key;
        if (key) prefer({ thinking: { ...preferences().thinking, [key]: level } });
      },
    }) as SettingsManager;
  }
}

const folderOf = (d: Detail | Draft) => ('place' in d && d.scratch) || d.location?.folder;

function scopeOf(models: LoomModel[]) {
  const { scope } = preferences();
  if (scope) return scope.flatMap((key) => models.find((each) => each.key === key) ?? []);
  return piScope(models);
}
