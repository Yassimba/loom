import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import type { SessionId } from '@earendil-works/pi-roam/v1';
import type { ConversationKey } from '@earendil-works/pi-roam/v1/harness';
import { type connect, SignInRequired } from './roam/connection.ts';
import { type Chat, openChat } from './roam/conversation.ts';
import { fileAt, searchFiles, uploadFile } from './roam/files.ts';
import { saveFolders } from './roam/folders.ts';
import { modelFacts, models, runsAt } from './roam/models.ts';
import { createSession, detail, listSessions, localFolder, setAutoCompact } from './roam/sessions.ts';
import { listSkills, listTemplates, parts, type Skill, type Template } from './roam/skills.ts';
import { followSpend, type Spend } from './roam/spend.ts';
import { followSubagents, followWork } from './roam/subagents.ts';
import { isDraft } from './roam/things.ts';
import type { Upload } from './tui/desktop.ts';
import type { Shell } from './tui/shell.ts';
import { reason } from './tui/text.ts';
import type { Client, Detail, Draft, ModelEntry, ModelFacts, Session, Subagent } from './types.ts';

type Connected = Awaited<ReturnType<typeof connect>>;
type Followed = ReturnType<typeof followSubagents> & {
  session: SessionId;
  all: Subagent[];
  spend?: Spend;
  unspend(): void;
  unwork(): void;
};
/** How Loom finds and reaches Roam. */
export type Roam = {
  discover(signal: AbortSignal): Promise<string>;
  connect(origin: string, lost: () => void): Promise<Connected>;
};

/** A session or a draft, from when it comes on screen until another does. It outlives a lost connection. */
export type Visit = {
  /** Nothing while it is a draft. */
  session?: Session;
  /** The subagent whose conversation this is, instead of the main one. */
  subagent?: ConversationKey;
  /** Nothing until Roam has answered. */
  details?: Detail | Draft;
  /** Nothing while it opens or Roam is out of reach. */
  chat?: Chat;
  facts?: ModelFacts;
  /** Whether the agent was at work when last heard of. */
  busy: boolean;
  skills: Promise<Skill[]>;
  templates: Promise<Template[]>;
  /** The session a draft became before the connection was lost. */
  made?: Session;
  /** Making that session, while it happens. A retry joins it. */
  making?: Promise<void>;
  /** The last message Roam has not confirmed, and how often its text had been said before. */
  unconfirmed?: { text: string; id: string; saidBefore: number };
};

/** The key of a visit's conversation. A draft has none. */
export const keyOf = (d: Detail | Draft) => (isDraft(d) ? undefined : `${d.session}:${d.conversation}`);

const NOT_READY = 'Please wait for the connection or current action.';
const CHANGED = 'Connection changed. Check the conversation before sending again.';

/**
 * The session or draft on screen and the connection it lives on, which is made again when it is lost. A caller works
 * on the `Visit` it was given and needs no check of its own: what a visit loads reaches the screen only while that
 * visit is on it, and `client` refuses while Roam is out of reach.
 */
export class Current {
  #visit: Visit | undefined;
  offline = false;
  #client: Connected | undefined;
  /** The subagents of the session on screen and what it cost. Followed also while a subagent is on screen. */
  #followed: Followed | undefined;
  readonly #closing = new AbortController();
  #reconnecting = false;
  #occupied = true;
  readonly #origin: string;
  readonly #cwd: string;
  readonly #ui: Shell;
  readonly #roam: Roam;
  readonly #images: () => boolean;
  readonly #working: (busy: boolean, session?: SessionId) => void;

  constructor(
    origin: string,
    cwd: string,
    ui: Shell,
    roam: Roam,
    images: () => boolean,
    /** Told whether the main agent of the session on screen works. There is no session yet for a draft. */
    working: (busy: boolean, session?: SessionId) => void,
  ) {
    this.#origin = origin;
    this.#cwd = cwd;
    this.#ui = ui;
    this.#roam = roam;
    this.#images = images;
    this.#working = working;
  }

  /** The connection. Throws while there is none. */
  get client(): Client {
    if (!this.#client) throw Error(NOT_READY);
    return this.#client;
  }

  /** What is on screen. */
  get visit(): Visit | undefined {
    return this.#visit;
  }

  get closing(): AbortSignal {
    return this.#closing.signal;
  }

  get closed() {
    return this.closing.aborted;
  }

  /** Connects, then runs `opening`. Until it settles `alone` refuses. */
  async start(opening: () => Promise<void>) {
    try {
      const client = await this.#roam.connect(this.#origin, () => this.#lost());
      if (this.closed) return client.close();
      this.#client = client;
      await opening();
    } finally {
      this.#occupied = false;
    }
  }

  /** Settles once `alone` takes an action again. */
  async free() {
    while (this.#occupied && !this.closed) await delay(20, undefined, { ref: false });
  }

  /** Runs one action at a time. Throws while another runs or Roam is out of reach. */
  async alone(action: () => Promise<void>) {
    if (this.#occupied || !this.#client) throw Error(NOT_READY);
    this.#occupied = true;
    try {
      await action();
    } finally {
      this.#occupied = false;
    }
  }

  get subagents(): readonly Subagent[] {
    return this.#followed?.all ?? [];
  }

  /** What the session on screen has cost, once Roam has told. */
  get spend() {
    return this.#followed?.spend;
  }

  /** Shows a session's main conversation, or a subagent's. */
  async open(session: Session, subagent?: ConversationKey) {
    const before = this.visit;
    await this.#show({
      session,
      subagent,
      ...nothingLoaded(),
      ...(before?.session?.id === session.id &&
        before.subagent === subagent && { unconfirmed: before.unconfirmed }),
    });
  }

  /** Shows a session that is only made at its first message. */
  async prepare(details: Draft) {
    await this.#show({ details, ...nothingLoaded() });
  }

  /** Reads a visit's settings again. */
  async refresh(visit: Visit) {
    const model = visit.details?.model;
    if (visit.session) visit.details = await detail(this.client, visit.session.id, visit.subagent);
    if (visit.details?.model !== model) visit.facts = undefined;
    this.#footer();
    this.#describeModel(visit);
  }

  renamed(id: string, name: string) {
    const { visit } = this;
    if (visit?.session?.id !== id) return;
    visit.session = { ...visit.session, name };
    this.#footer();
  }

  /** Sends a message to the visit on screen. A draft becomes a session first. */
  async send(text: string, mode?: 'steer' | 'followUp') {
    const draft = this.visit;
    if (draft?.details && isDraft(draft.details)) {
      // A mistyped skill is told before anything is made.
      if (text.startsWith('/skill:')) await parts(text, { skills: await draft.skills });
      await this.#make(draft, draft.details);
    }
    const { visit, client } = this;
    if (!visit?.chat || !visit.details) throw Error(CHANGED);
    const { chat, details } = visit;
    const skills = text.includes('@') || text.startsWith('/skill:') ? await visit.skills : [];
    if (visit.chat !== chat) throw Error(CHANGED);
    // One id for every try of a message, so that Roam takes it once. Seeing it arrive ends that.
    const saidBefore = chat.said().filter((said) => said === text.replace(/^\/skill:/, '@')).length;
    const again = visit.unconfirmed;
    const id = again?.text === text && again.saidBefore >= saidBefore ? again.id : randomUUID();
    visit.unconfirmed = { text, id, saidBefore };
    // Roam fills in a template only when its name comes first, so command output waits for another message.
    const output = /^\/(?!skill:)/.test(text) ? undefined : this.#ui.commandOutput();
    const file = (path: string) => fileAt(client, details, path);
    await chat.submit(text, id, { skills, file }, mode, output?.text);
    output?.clear();
    visit.unconfirmed = undefined;
  }

  /** Stops the agent and gives the queued messages back to the conversation they were for. */
  async abort() {
    const { visit } = this;
    if (!visit?.chat || !visit.details) return;
    const key = keyOf(visit.details);
    const queued = await visit.chat.abort();
    if (queued) this.#ui.restore(queued, key);
  }

  async stopSubagent({ name, conversation }: Subagent) {
    await this.#followed?.stop(conversation);
    this.#ui.status(`Stopped ${name}`);
  }

  /** What puts files on the machine of the visit now on screen. */
  uploader(): Upload {
    const { client, visit } = this;
    const details = visit?.details;
    if (!details) throw Error(NOT_READY);
    return (name, body) => uploadFile(client, details, this.#origin, name, body);
  }

  report(error: unknown) {
    if (!this.closed) this.#ui.status(reason(error));
  }

  /** Leaves Roam. Answers the session that was on screen. */
  close(): Session | undefined {
    this.#closing.abort();
    this.visit?.chat?.close();
    this.#unfollow();
    this.#client?.close();
    this.#client = undefined;
    return this.visit?.session;
  }

  async #show(visit: Visit) {
    const { client } = this;
    this.visit?.chat?.close();
    visit.chat = undefined;
    this.#visit = visit;
    /** Whether what was asked for this visit over this connection may still reach the screen. */
    const live = () => this.visit === visit && this.#client === client;
    const { session } = visit;
    this.#follow(session?.id, visit.subagent);
    this.#ui.render({ busy: false, canSend: !session, canStop: false, items: [] });
    if (!session) {
      this.#working(false);
      this.#introduce(visit, client, live);
      this.#ui.status('');
      return;
    }
    this.#footer();
    this.#ui.status('Opening…');
    const details = await detail(client, session.id, visit.subagent);
    if (!live()) return;
    visit.details = details;
    this.#introduce(visit, client, live);
    const chat = await openChat(
      client,
      details,
      (view) => {
        if (!live()) return;
        this.#ui.render(view);
        if (visit.busy && !view.busy) void this.#learnName(visit);
        visit.busy = view.busy;
      },
      (error) => {
        if (!live()) return;
        this.#lost();
        this.#ui.status('Live updates interrupted · reconnecting · ' + reason(error));
      },
      this.#images,
    );
    if (!live()) return chat.close();
    visit.chat = chat;
    this.#ui.recall(chat.said());
    this.#footer();
    this.#ui.status('');
  }

  /** Follows the subagents of a session until another is on screen or Roam is out of reach. */
  #follow(session: SessionId | undefined, viewed: ConversationKey | undefined) {
    if (this.#followed?.session !== session) this.#unfollow();
    if (session && !this.#followed) {
      const update = (all: Subagent[]) => {
        if (this.#followed !== followed) return;
        followed.all = all;
        this.#ui.subagents(all, this.visit?.subagent);
      };
      const spent = (spend: Spend) => {
        if (this.#followed !== followed) return;
        followed.spend = spend;
        this.#footer();
      };
      const followed: Followed = {
        session,
        all: [],
        unspend: followSpend(this.client, session, spent),
        unwork: followWork(this.client, session, (busy) => {
          if (this.#followed === followed) this.#working(busy, session);
        }),
        ...followSubagents(this.client, session, update, (error) => this.report(error)),
      };
      this.#followed = followed;
    }
    this.#ui.subagents(this.#followed?.all ?? [], viewed);
  }

  #unfollow() {
    if (!this.#followed) return;
    this.#followed.close();
    this.#followed.unspend();
    this.#followed.unwork();
    this.#followed = undefined;
    this.#ui.subagents([]);
  }

  /** Fills in around the editor what depends on where the visit works, as it arrives. */
  #introduce(visit: Visit, client: Client, live: () => boolean) {
    const details = visit.details!;
    const key = keyOf(details);
    this.#ui.target(key);
    this.#footer();
    const orNone = <T>(what: string, list: Promise<T[]>) =>
      list.catch((error): T[] => {
        if (live()) this.report(`${what} unavailable: ${reason(error)}`);
        return [];
      });
    visit.skills = orNone('Skills', listSkills(client, details));
    visit.templates = orNone('Prompt templates', listTemplates(client, details));
    this.#describeModel(visit);
    let offered: Promise<ModelEntry[]> | undefined;
    const fill = async () => {
      const directory = await localFolder(client, details).catch(() => undefined);
      if (!live()) return;
      const sources = {
        directory,
        // The editor does not catch what a search throws.
        find: (query: string) => searchFiles(client, details, query).catch(() => []),
        models: () => (offered ??= models(client, details).catch(() => [])),
        levels: () => visit.facts?.thinkingLevels ?? [],
      };
      this.#ui.target(key, sources);
      const [skills, templates] = await Promise.all([visit.skills, visit.templates]);
      if (live()) this.#ui.target(key, { ...sources, skills, templates });
    };
    void fill();
  }

  /** Makes a draft's session and shows it, once however often it is asked. */
  #make(visit: Visit, draft: Draft) {
    visit.making ??= this.#makeSession(visit, draft).finally(() => (visit.making = undefined));
    return visit.making;
  }

  async #makeSession(visit: Visit, draft: Draft) {
    const { client } = this;
    visit.made ??= await createSession(client, draft);
    try {
      const details = await detail(client, visit.made.id);
      if (!draft.autoCompact) await setAutoCompact(client, details, false);
      if (draft.folders.length) await saveFolders(client, details, draft.folders);
    } catch (error) {
      // Without a connection the rest follows once there is one again.
      if (this.#client === client) await this.open(visit.made);
      throw error;
    }
    await this.open(visit.made);
  }

  /** Roam names a session after its first message. */
  async #learnName(visit: Visit) {
    if (!visit.session || visit.session.name) return;
    const { id } = visit.session;
    const found = (await listSessions(this.client).catch(() => [])).find((session) => session.id === id);
    if (found?.name) this.renamed(id, found.name);
  }

  #describeModel(visit: Visit) {
    const { details } = visit;
    if (!details) return;
    const { model } = details;
    void modelFacts(this.client, details)
      .catch(() => undefined)
      .then((facts) => {
        if (visit.details?.model !== model) return;
        visit.facts = facts;
        this.#footer();
      });
  }

  #footer() {
    if (this.closed) return;
    const { session, details, facts } = this.visit ?? {};
    const draft = details && isDraft(details) ? details : undefined;
    const noProject = (session ?? draft)?.project === '';
    const place = noProject
      ? `No project · ${draft?.scratch ? 'starts in a new empty folder' : '/project makes one'}`
      : '';
    this.#ui.footer({
      folder: draft?.scratch ?? details?.location?.folder ?? this.#cwd,
      name: session?.name,
      model: facts?.model ?? details?.model.split('/').slice(1).join('/'),
      provider: facts?.provider,
      providers: facts?.providers,
      reasoning: (facts?.thinkingLevels.length ?? 0) > 1,
      thinking: details && facts ? runsAt(details.thinking, facts.thinkingLevels) : details?.thinking,
      cost: this.spend?.total,
      contextWindow: facts?.contextWindow,
      autoCompact: details?.autoCompact,
      status: this.offline ? 'Reconnecting to Roam…' : place,
    });
  }

  #lost() {
    if (this.closed || !this.#client) return;
    this.#unfollow();
    this.#client.close();
    this.#client = undefined;
    this.offline = true;
    this.visit?.chat?.close();
    if (this.visit) this.visit.chat = undefined;
    this.#footer();
    this.#ui.status('Disconnected · preserving your draft');
    if (!this.#reconnecting) void this.#reconnect();
  }

  async #reconnect() {
    this.#reconnecting = true;
    try {
      for (let wait = 500; !this.#client; wait = Math.min(wait * 2, 10000)) {
        await delay(wait, undefined, { ref: false });
        if (this.closed) return;
        try {
          const origin = await this.#roam.discover(this.closing);
          if (this.closed) return;
          if (origin !== this.#origin) return this.#ui.status('Roam instance changed · restart loom');
          const client = await this.#roam.connect(this.#origin, () => this.#lost());
          if (this.closed) return client.close();
          this.#client = client;
          this.offline = false;
        } catch (error) {
          if (this.closed) return;
          if (error instanceof SignInRequired) return this.report(error);
          this.#ui.status('Reconnecting · check Roam or sign in again');
          continue;
        }
        try {
          await this.#resume();
        } catch (error) {
          // Lost once more while opening: go round again.
          if (this.#client) this.report(error);
        }
      }
    } finally {
      this.#reconnecting = false;
    }
  }

  /** Puts the visit on screen back to work over a new connection. */
  async #resume() {
    const { visit } = this;
    if (visit?.made && visit.details && isDraft(visit.details)) await this.#make(visit, visit.details);
    else if (visit) await this.#show(visit);
    else {
      this.#footer();
      this.#ui.status('Reconnected · /resume to choose a session');
    }
  }
}

const nothingLoaded = () => ({
  busy: false,
  skills: Promise.resolve<Skill[]>([]),
  templates: Promise.resolve<Template[]>([]),
});
