import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import type { AgentSession, SessionManager } from './pi.ts';
import { bashExecutionToText } from './pi.ts';
import { exportSession } from './export.ts';
import { Replay, type Told } from './events.ts';
import type { Link } from './link.ts';
import { type Chat, openChat } from './roam/conversation.ts';
import { fileAt } from './roam/files.ts';
import { saveFolders } from './roam/folders.ts';
import { type LoomModel, setModel as chooseModel, thinkingOf } from './roam/models.ts';
import { renameSession } from './roam/session-actions.ts';
import { createSession, detail, listSessions, localFolder, setAutoCompact } from './roam/sessions.ts';
import { listSkills, listTemplates, parts, type Skill, type Template } from './roam/skills.ts';
import { followSpend, type Spend } from './roam/spend.ts';
import { isDraft } from './roam/things.ts';
import { reason } from './text.ts';
import type { Conversation, Detail, Draft, Session } from './types.ts';
import type { ConversationKey } from '@earendil-works/pi-roam/v1/harness';

/** What a session has to say outside its conversation. */
export type Voice = {
  error(text: string): void;
  /** Puts text back in front of what is being typed in the session it came from. */
  giveBack(text: string, session: RoamSession): void;
  /** Shows a summary below the conversation it sums up. */
  summary(text: string, tokensBefore: number): void;
  /** Something the footer or the title shows has changed. */
  changed(): void;
  /** There is more to complete to. */
  completions(): void;
};

/** What Pi's agent session keeps to itself and an agent elsewhere has to move. */
type Inside = Omit<AgentSession, 'agent'> & {
  _isAgentRunActive: boolean;
  _agentRunAbortRequested: boolean;
  _steeringMessages: string[];
  _followUpMessages: string[];
  _emit(event: object): void;
  _emitQueueUpdate(): void;
  _emitAgentSettled(): Promise<void>;
  _resolveIdleWaitIfIdle(): void;
  _tryExecuteExtensionCommand(text: string): Promise<boolean>;
  agent: Pick<AgentSession['agent'], 'state'> & {
    processEvents(event: object): Promise<void>;
    activeRun?: object;
  };
};

/** How long after a message the agent may take to start, in milliseconds. */
const START = 3000;

/** A session of Roam's, or a draft that becomes one with its first message, behind a session of Pi's. */
export class RoamSession {
  /** Nothing while it is a draft. */
  session?: Session;
  /** The subagent whose conversation this is, instead of the main one. */
  readonly subagent?: ConversationKey;
  details: Detail | Draft;
  readonly models: LoomModel[];
  readonly file: SessionManager;
  spend?: Spend;
  usage: Conversation['usage'];
  canSend = true;
  /** The working folder, when it is on this computer. */
  directory?: string;
  skills: Skill[] = [];
  templates: Template[] = [];
  readonly #link: Link;
  readonly #voice: Voice;
  #chat: Chat | undefined;
  #replay: Replay | undefined;
  #pi!: Inside;
  #unspend = () => {};
  #events: Promise<void>;
  #hear!: () => void;
  #closed = false;
  /** From a message until the agent is seen to work on it. */
  #starting = false;
  #asked: Promise<unknown> = Promise.resolve();
  /** What `!` commands printed, for the next message. */
  #output: string[] = [];
  /** The session a draft became before the connection was lost, and making it, which a second try joins. */
  #made?: Session;
  #making?: Promise<void>;
  /** The last message Roam has not confirmed, and how often its text had been said before. */
  #unconfirmed?: { text: string; id: string; saidBefore: number };
  #name = '';

  constructor(
    link: Link,
    voice: Voice,
    opened: {
      session?: Session;
      subagent?: ConversationKey;
      details: Detail | Draft;
      models: LoomModel[];
      file: SessionManager;
    },
  ) {
    this.#link = link;
    this.#voice = voice;
    this.session = opened.session;
    this.subagent = opened.subagent;
    this.details = opened.details;
    this.models = opened.models;
    this.file = opened.file;
    // Nothing is told before Pi's screen listens.
    this.#events = new Promise((resolve) => (this.#hear = resolve));
  }

  get id() {
    return this.session?.id;
  }

  /** The model Pi has now. */
  model() {
    return this.#pi?.model as LoomModel | undefined;
  }

  get name() {
    return this.session ? this.session.name : this.#name;
  }

  get project() {
    return this.session?.project ?? (isDraft(this.details) ? this.details.project : '');
  }

  /** Loads the conversation. `fill` gets it once, and changes after that go to Pi as events. */
  async open(fill: (now: Conversation, chat: Chat) => Promise<void>) {
    if (this.session) await this.#watch(fill);
    void this.#introduce();
  }

  async #watch(fill?: (now: Conversation, chat: Chat) => Promise<void>) {
    const { client } = this.#link;
    const details = this.details as Detail;
    let chat: Chat | undefined;
    let first: Conversation | undefined;
    const update = (now: Conversation) => {
      if (!chat) first = now;
      else this.#update(now);
    };
    chat = await openChat(client, details, update, (error) => {
      if (!this.#closed && this.#chat === chat) void this.#broken(error);
    });
    if (this.#closed) return chat.close();
    this.#chat = chat;
    const now = first!;
    const { pictured } = chat;
    await fill?.(now, chat);
    this.#replay ??= new Replay(fill ? now.said : [], fill ? now.live : {}, {
      tell: (event) => this.#tell(event),
      pictured: (message) => this.#chat?.pictured(message) ?? pictured(message),
    });
    this.#update(now);
    this.#unspend();
    this.#unspend = followSpend(client, details.session, (spend) => {
      this.spend = spend;
      this.#voice.changed();
    });
  }

  /** Why there is nothing to say things to, while Roam is there. */
  #over?: string;
  /** The conversation ended by itself. Its session may be archived, or Roam may only have started it anew. */
  async #broken(error: unknown) {
    this.disconnected();
    await delay(300);
    if (this.#closed || !this.#link.online) return;
    await this.#watch().catch(() => {
      this.#over = `This session is closed: ${reason(error)}. /resume or /new opens another.`;
      this.#voice.error(this.#over);
    });
  }

  #update(now: Conversation) {
    this.usage = now.usage ?? this.usage;
    this.canSend = now.canSend;
    this.#events = this.#events
      .then(() => this.#replay?.change(now))
      .then(() => this.#voice.changed())
      .catch((error) => this.#voice.error(reason(error)));
  }

  /** Reads around the conversation what the editor completes to. */
  async #introduce() {
    const { client } = this.#link;
    const { details } = this;
    const orNone = <T>(what: string, list: Promise<T[]>) =>
      list.catch((error): T[] => {
        if (!this.#closed && this.#link.online) this.#voice.error(`${what} unavailable: ${reason(error)}`);
        return [];
      });
    [this.skills, this.templates] = await Promise.all([
      orNone('Skills', listSkills(client, details)),
      orNone('Prompt templates', listTemplates(client, details)),
    ]);
    if (!this.#closed) this.#voice.completions();
  }

  /** Drives a session of Pi's from now on: what Pi asks of it goes to Roam, and what Roam tells comes from it. */
  attach(session: AgentSession) {
    const pi = (this.#pi = session as unknown as Inside);
    // Pi's agent lets nobody hear an event outside a run of its own.
    pi.agent.activeRun = { abortController: new AbortController(), promise: Promise.resolve(), resolve() {} };
    const {
      sendCustomMessage,
      subscribe,
      reload,
      setModel,
      setThinkingLevel,
      recordBashResult,
      executeBash,
      getSessionStats,
      dispose,
    } = session;
    Object.assign(session, {
      subscribe: (listener: Parameters<AgentSession['subscribe']>[0]) => {
        this.#hear();
        return subscribe.call(session, listener);
      },
      reload: async (...how: Parameters<AgentSession['reload']>) => {
        // Pi cannot do this without a model.
        const none = !session.model;
        if (none) session.agent.state.model = { id: '', name: '', provider: '' } as LoomModel;
        await reload.apply(session, how).finally(() => {
          if (none) Object.assign(session.agent.state, { model: undefined });
        });
      },
      prompt: (text: string, options?: Parameters<AgentSession['prompt']>[1]) =>
        this.#send(text, options?.streamingBehavior),
      sendUserMessage: (
        content: Parameters<AgentSession['sendUserMessage']>[0],
        options?: Parameters<AgentSession['sendUserMessage']>[1],
      ) => this.#ask(() => this.#send(textOf(content), options?.deliverAs, options?.expandPromptTemplates)),
      // One for the agent goes to Roam. Any other is only shown, as Pi shows it.
      sendCustomMessage: async (...[message, how]: Parameters<AgentSession['sendCustomMessage']>) => {
        if (!how?.triggerTurn && !how?.deliverAs) return sendCustomMessage.call(session, message, how);
        const mode = how.deliverAs === 'followUp' ? 'followUp' : 'steer';
        return this.#ask(() => this.#send(textOf(message.content), mode, false));
      },
      setActiveToolsByName: () =>
        this.#voice.error('pi.setActiveTools belongs to the agent, which runs in Pi Roam.'),
      steer: (text: string) => this.#send(text, 'steer'),
      followUp: (text: string) => this.#send(text, 'followUp'),
      abort: () => this.#stop(),
      abortCompaction: () => void this.#stop(),
      compact: async (instructions?: string) => {
        if (!this.#chat) throw Error('Nothing to compact yet.');
        await this.#chat.compact(instructions).catch((error) => {
          this.#voice.error(reason(error));
          throw error;
        });
      },
      setSessionName: (name: string) => this.#rename(name),
      // An extension may name a model that Roam does not offer.
      setModel: async (...[{ provider, id }, options]: Parameters<AgentSession['setModel']>) => {
        const offered = this.models.find((each) => each.provider === provider && each.id === id);
        if (!offered) throw Error(`This session is not offered ${provider}/${id}.`);
        await setModel.call(session, offered, options);
      },
      // Every way of Pi's to choose a model or a level ends here.
      setThinkingLevel: (...level: Parameters<AgentSession['setThinkingLevel']>) => {
        setThinkingLevel.apply(session, level);
        void this.#choose();
      },
      getAvailableThinkingLevels: () => [...((session.model as LoomModel | undefined)?.levels ?? ['off'])],
      setAutoCompactionEnabled: (enabled: boolean) => {
        this.#change(() => setAutoCompact(this.#link.client, this.details, enabled));
      },
      executeBash: async (...command: Parameters<AgentSession['executeBash']>) => {
        if (isDraft(this.details) && this.details.scratch !== undefined)
          throw Error('this chat gets its folder with the first message.');
        if (!this.directory) throw Error('! runs on this computer, and this session has no folder here.');
        return executeBash.apply(session, command);
      },
      recordBashResult: (...[command, result, options]: Parameters<AgentSession['recordBashResult']>) => {
        recordBashResult.call(session, command, result, options);
        if (!options?.excludeFromContext)
          this.#output.push(
            bashExecutionToText({ role: 'bashExecution', command, timestamp: Date.now(), ...result }),
          );
      },
      getSessionStats: () => {
        const stats = getSessionStats.call(session);
        const { input, output, cacheRead, cacheWrite, totalTokens: total } = this.usage ?? NOTHING;
        const tokens = { input, output, cacheRead, cacheWrite, total };
        const sessionFile = `none, it is in Pi Roam${this.project && ` · ${this.project}`}`;
        const sessionId = this.id ?? 'none yet';
        return { ...stats, sessionFile, sessionId, tokens, cost: this.spend?.total ?? 0 };
      },
      exportToHtml: (path?: string) => this.#export(path),
      exportToJsonl: () => {
        throw Error('Exports go through exportToHtml.');
      },
      dispose: () => {
        this.close();
        dispose.call(session);
      },
    });
    const { isIdle } = Object.getOwnPropertyDescriptors(Object.getPrototypeOf(session));
    Object.defineProperties(session, {
      autoCompactionEnabled: { get: () => this.details.autoCompact, configurable: true },
      isIdle: { get: () => isIdle.get!.call(session) && !this.#starting, configurable: true },
    });
  }

  async #tell(event: Told) {
    const pi = this.#pi;
    if (this.#closed) return;
    switch (event.type) {
      case 'agent_start':
        this.#starting = false;
        pi._isAgentRunActive = true;
        pi._agentRunAbortRequested = false;
        break;
      case 'settled':
        await pi._emitAgentSettled();
        void this.refresh();
        return;
      case 'queue':
        pi._steeringMessages = event.steer;
        pi._followUpMessages = event.followUp;
        return pi._emitQueueUpdate();
      case 'error':
        return this.#voice.error(event.text);
      case 'compaction_start':
        return pi._emit(event);
      case 'compaction_end': {
        const { summary, failed } = event;
        const reason = 'manual';
        if (!summary)
          return pi._emit({ type: 'compaction_end', reason, aborted: false, errorMessage: failed });
        this.file.appendCompaction(summary.text, null, summary.tokensBefore);
        pi.refreshContext();
        // With the summary in it, Pi would take the conversation above off the screen.
        pi._emit({ type: 'compaction_end', reason, aborted: false });
        return this.#voice.summary(summary.text, summary.tokensBefore);
      }
    }
    await pi.agent.processEvents(event);
  }

  /** Changes something in Roam that Pi does not wait for. */
  #change(change: () => Promise<void>) {
    (async () => change())().then(
      () => this.#voice.changed(),
      (error) => this.#voice.error(reason(error)),
    );
  }

  /** Does what an extension asks after what it asked before. */
  #ask<T>(work: () => Promise<T>): Promise<T> {
    const done = this.#asked.then(work);
    this.#asked = done.catch(() => {});
    return done;
  }

  async #send(typed: string, mode?: 'steer' | 'followUp', commands = true) {
    let text = typed;
    if (commands && text.startsWith('/')) {
      if (await this.#pi._tryExecuteExtensionCommand(text)) return;
      const name = text.slice(1).split(/\s/)[0];
      if (!name.startsWith('skill:') && !this.templates.some((template) => template.name === name))
        throw Error(`Unknown command: /${name}`);
    }
    const { extensionRunner } = this.#pi;
    if (extensionRunner.hasHandlers('input')) {
      const input = await extensionRunner.emitInput(text, undefined, 'interactive', mode);
      if (input.action === 'handled') return;
      if (input.action === 'transform') text = input.text;
    }
    this.#starting = true;
    const over = () => {
      this.#starting = false;
      this.#pi._resolveIdleWaitIfIdle();
    };
    try {
      await this.#submit(text, mode);
    } catch (error) {
      over();
      this.#voice.giveBack(typed, this);
      throw error;
    }
    setTimeout(over, START).unref();
  }

  async #submit(text: string, mode?: 'steer' | 'followUp') {
    const { client } = this.#link;
    if (isDraft(this.details)) {
      // A mistyped skill is told before anything is made.
      if (text.startsWith('/skill:')) await parts(text, { skills: this.skills });
      await this.#make(this.details);
    }
    const chat = this.#chat;
    if (!chat) throw Error(this.#over ?? 'Roam is out of reach. Your message is still in the editor.');
    // One id for every try of a message, so that Roam takes it once. Seeing it arrive ends that.
    const saidBefore = chat.said().filter((said) => said === text.replace(/^\/skill:/, '@')).length;
    const again = this.#unconfirmed;
    const id = again?.text === text && again.saidBefore >= saidBefore ? again.id : randomUUID();
    this.#unconfirmed = { text, id, saidBefore };
    // Roam fills in a template only when its name comes first, so command output waits for another message.
    const output = /^\/(?!skill:)/.test(text) ? [] : [...this.#output];
    const file = (path: string) => fileAt(client, this.details, path);
    await chat.submit(text, id, { skills: this.skills, file }, mode, output.join('\n\n'));
    this.#output.splice(0, output.length);
    this.#unconfirmed = undefined;
  }

  /** Makes a draft's session, once however often it is asked. */
  #make(draft: Draft) {
    this.#making ??= this.#makeSession(draft).finally(() => (this.#making = undefined));
    return this.#making;
  }

  async #makeSession(draft: Draft) {
    const { client } = this.#link;
    this.#made ??= await createSession(client, draft);
    const details = await detail(client, this.#made.id);
    if (!draft.autoCompact) await setAutoCompact(client, details, false);
    if (draft.folders.length) await saveFolders(client, details, draft.folders);
    if (this.#name) await renameSession(client, this.#made.id, this.#name);
    this.session = { ...this.#made, name: this.#name };
    this.details = details;
    await this.locate();
    await this.#watch();
    this.#voice.changed();
    this.#voice.completions();
  }

  async #stop() {
    await this.#asked;
    const chat = this.#chat;
    if (!chat || this.#closed) return;
    this.#pi._agentRunAbortRequested = true;
    try {
      const queued = await chat.abort();
      if (queued) this.#voice.giveBack(queued, this);
    } catch (error) {
      this.#voice.error(reason(error));
    }
  }

  /** Takes the person's own queued messages back out of the queue. Answers whether there were any. */
  async dequeue() {
    const queued = await this.#chat?.dequeue();
    if (queued) this.#voice.giveBack(queued, this);
    return !!queued;
  }

  #rename(name: string) {
    if (this.session) {
      const { id } = this.session;
      this.#change(() => renameSession(this.#link.client, id, name));
    }
    this.named(name);
  }

  /** Takes over a name that Roam has already. */
  named(name: string) {
    this.#name = name;
    if (this.session) this.session = { ...this.session, name };
    this.file.appendSessionInfo(name);
    this.#pi._emit({ type: 'session_info_changed', name });
  }

  /** Tells Roam the model and level that Pi has now. */
  async #choose() {
    const model = this.#pi.model as LoomModel | undefined;
    const thinking = this.#pi.thinkingLevel;
    if (!model?.key || (model.key === this.details.model && thinking === this.details.thinking)) return;
    const { details } = this;
    try {
      await this.#ask(() => chooseModel(this.#link.client, details, model, thinking));
      details.model = model.key;
      details.thinking = thinking;
      this.#voice.changed();
    } catch (error) {
      this.#voice.error(reason(error));
      this.#show();
    }
  }

  /** Shows the model and level that Roam has. */
  #show() {
    const { state } = this.#pi.agent;
    const model = this.models.find(({ key }) => key === this.details.model);
    if (model) state.model = model;
    state.thinkingLevel = thinkingOf(this.details, model);
    this.#pi._emit({ type: 'thinking_level_changed', level: state.thinkingLevel });
  }

  /** Reads again what others may have changed, and the name Roam gives a session after its first message. */
  async refresh() {
    if (!this.session || !this.#link.online) return;
    const { client } = this.#link;
    const { id } = this.session;
    try {
      const [details, rows] = await Promise.all([detail(client, id, this.subagent), listSessions(client)]);
      if (this.#closed) return;
      const moved = details.model !== this.details.model || details.thinking !== this.details.thinking;
      this.details = details;
      if (moved) this.#show();
      const now = rows.find((row) => row.id === id);
      if (now) this.session = { ...now };
      if (now?.name && now.name !== this.file.getSessionName()) this.named(now.name);
      this.#voice.changed();
    } catch {
      // What was known still shows.
    }
  }

  async locate() {
    const { client, elsewhere } = this.#link;
    this.directory = elsewhere ? undefined : await localFolder(client, this.details).catch(() => undefined);
  }

  /** Goes on over a new connection. */
  async reconnected() {
    if (this.#made && isDraft(this.details)) await this.#make(this.details);
    else if (this.session) await this.#watch();
    if (!this.skills.length) void this.#introduce();
  }

  /** The connection is gone. */
  disconnected() {
    this.#chat?.close();
    this.#chat = undefined;
    this.#unspend();
    this.#unspend = () => {};
  }

  /** The whole conversation, straight from Roam. */
  async whole() {
    if (!this.#chat) throw Error('No messages yet.');
    return this.#chat.whole();
  }

  async #export(path?: string) {
    const folder = this.details.location?.folder ?? '';
    return exportSession(await this.whole(), { id: this.id ?? '', name: this.name, folder }, path);
  }

  close() {
    this.#closed = true;
    this.disconnected();
  }
}

const NOTHING = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0 };

function textOf(content: Parameters<AgentSession['sendUserMessage']>[0]) {
  if (typeof content === 'string') return content;
  return content
    .map((part) => {
      if (part.type !== 'text') throw Error('loom sends text only from an extension.');
      return part.text;
    })
    .join('\n');
}
