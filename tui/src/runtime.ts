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

/** What Pi's runtime keeps to itself and sessions elsewhere have to go through. */
type Inside = {
  emitBeforeSwitch(reason: 'new' | 'resume', target?: string): Promise<{ cancelled: boolean }>;
  teardownCurrent(reason: 'new' | 'resume', target?: string): Promise<void>;
  apply(result: object): void;
  finishSessionReplacement(withSession?: unknown): Promise<void>;
};
type NewSession = NonNullable<Parameters<AgentSessionRuntime['newSession']>[0]>;

/** The path Pi knows a session of Roam's by. */
export const pathOf = (session: Session | undefined) => session && `roam:${session.id}`;

/** Pi's runtime over Roam's sessions: it opens them, and Pi's session, extensions and screen do the rest. */
export class Sessions {
  readonly #link: Link;
  readonly #cwd: string;
  readonly #voice: Voice;
  /** Loom's own extensions, which are there before the others. */
  readonly own: InlineExtension[];
  #read: InlineExtension[] = [];
  #models!: ModelRuntime;
  /** What Pi's runtime makes a session for next. */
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
  /** Text that came back to a session after it left the screen, by its id. */
  readonly #kept = new Map<string, string>();

  /** Puts text back in the editor of the session it came from, now or when that one is opened again. */
  giveBack(text: string, from: RoamSession, show: (text: string) => void) {
    if (from === this.current) show(text);
    else if (from.id) this.#kept.set(from.id, text);
  }

  /** Reads the files of extensions again, for the next session. */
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
        throw Error('Pi’s session files do not open here. /resume lists the sessions of Pi Roam.');
      },
      fork: async () => {
        throw Error('Pi Roam keeps one line of conversation, so a session cannot be forked.');
      },
      importFromJsonl: async () => {
        throw Error('Pi Roam does not take session files.');
      },
    });
    return this.runtime;
  }

  /** Shows a session, a subagent's conversation in one, or a draft that is made at its first message. */
  open(target: Draft | Session, subagent?: ConversationKey, reason: 'new' | 'resume' = 'resume') {
    return this.#replace(this.runtime as unknown as Inside, reason, () => this.#load(target, subagent));
  }

  async #startNew(inside: Inside, { setup, withSession }: NewSession) {
    if (setup) throw Error('newSession({ setup }) writes a session file, which Pi Roam does not take.');
    return this.#replace(inside, 'new', async () => this.#load(await this.draft()), withSession);
  }

  /** A draft in the folder Loom was started in. That folder is not on another computer, so there it gets a new one. */
  fresh(): Promise<Draft> {
    const { client, elsewhere } = this.#link;
    return elsewhere ? draftScratch(client) : draftHere(client, this.#cwd);
  }

  /** A draft in the project and folder of the session on screen, or in this folder when that is out of reach. */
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
      // Pi stops the agent of the session it leaves. Here it goes on working.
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

  /** Reads a session from Roam, whole, before the one on screen goes. */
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
    // Pi shows what is left for the model. The person sees the whole conversation.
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
        // Skills, templates and instructions are the agent's, which Roam reads where it runs.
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
    // One runtime serves every session, with the models of the one on screen.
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
    // Pi would choose one itself, which Roam knows nothing of.
    if (!model) Object.assign(made.session.agent.state, { model: undefined });
    next.attach(made.session);
    this.current = next;
    return { ...made, services, diagnostics: services.diagnostics, modelFallbackMessage: undefined };
  }

  factories(): InlineExtension[] {
    return [...this.own, ...this.#read];
  }

  #offered: LoomModel[] = [];

  /** Pi's catalogue of models, with those Roam offers in it. */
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

  /** Pi's settings, with what a person chooses about models kept by Loom: Pi's own would name the models of Pi. */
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

/** Where the session works, as it is shown. */
const folderOf = (d: Detail | Draft) => ('place' in d && d.scratch) || d.location?.folder;

/** The models Ctrl+P cycles through: those chosen in Loom, else those chosen in Pi. */
function scopeOf(models: LoomModel[]) {
  const { scope } = preferences();
  if (scope) return scope.flatMap((key) => models.find((each) => each.key === key) ?? []);
  return piScope(models);
}
