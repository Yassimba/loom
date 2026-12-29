import { existsSync, readdirSync, realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import type { Component, KeyId } from '@earendil-works/pi-tui';
import type { SessionId } from '@earendil-works/pi-roam/v1';
import type { ConversationKey } from '@earendil-works/pi-roam/v1/harness';
import { type App, execute } from './commands.ts';
import { modelFacts, models, piProviders, setModel } from './roam/models.ts';
import { type Found, pluginExtensions } from './roam/plugins.ts';
import { isDraft } from './roam/things.ts';
import {
  createEventBus,
  createExtensionRuntime,
  createJiti,
  type Extension,
  type ExtensionFactory,
  type ExtensionShortcut,
  type ReplacedSessionContext,
  ExtensionRunner,
  getAgentDir,
  keys,
  loadExtensionFromFactory,
  modulesOfPi,
  SessionManager,
  type ToolRenderers,
} from './tui/pi.ts';
import { guard } from './tui/extension-ui.ts';
import type { Listed } from './tui/completion.ts';
import { reason } from './tui/text.ts';
import type { Visit } from './current.ts';
import type { Client } from './types.ts';

/** What `ctx.roam` gives an extension besides Pi's own `ctx`. Reading it throws while Roam is out of reach. */
export type RoamContext = {
  /** Reaches the plugin's own contract: `ctx.roam.host.get(MyThing, params, ctx.roam.context)`. */
  host: Client['host'];
  context: Client['ctx'];
  /** Nothing while the first message has not been sent. */
  session?: SessionId;
  conversation?: ConversationKey;
};

/** What a terminal can tell. The agent runs in Roam, so Pi's other events never happen here. */
const EVENTS = new Set([
  'session_start',
  'session_shutdown',
  'agent_start',
  'agent_settled',
  'ui_prompt_start',
  'ui_prompt_end',
]);
const stackOf = (error: unknown) => (error instanceof Error ? (error.stack ?? '') : '');
const agentOnly = (what: string) => (): never => {
  throw Error(`${what} belongs to the agent, which runs in Pi Roam. Put it in a Pi Roam plugin.`);
};

/** The extensions a person put in `loom-extensions` in Pi's agent folder: a file, or a folder with an index. */
function ownExtensions(): Found[] {
  const folder = join(getAgentDir(), 'loom-extensions');
  if (!existsSync(folder)) return [];
  return readdirSync(folder)
    .sort()
    .flatMap((file) => {
      const name = file.replace(/\.[jt]s$/, '');
      const paths = name === file ? ['index.ts', 'index.js'].map((index) => join(file, index)) : [file];
      return paths
        .map((path) => ({ path: join(folder, path), name }))
        .filter(({ path }) => existsSync(path))
        .slice(0, 1);
    });
}

const require = createRequire(import.meta.url);
/** The packages an extension shares with Loom, as Pi's bundled build shares its own, and Roam's for its contracts. */
const shared = (modules: Record<string, unknown>) =>
  new Proxy(modules, {
    has: (ofPi, id) => id in ofPi || /^@earendil-works\/pi-roam\/v1(\/|$)/.test(String(id)),
    get: (ofPi, id: string) => ofPi[id] ?? require(fileURLToPath(import.meta.resolve(id))),
  });

/** How long one extension may take to load, in milliseconds, before the others go on without it. */
const PATIENCE = 5000;
/** How long the extensions may take over one event, in milliseconds, before Loom goes on. */
const ANSWER = 1500;
/** What an extension hears that still uses the `ctx` of a session that is gone. */
const STALE = 'This session is gone, and this ctx with it. Use the one that session_start gives.';
/** How long after a message the agent may take to start, in milliseconds. */
const START = 3000;
/** The folder of Loom's own code, as it shows in a stack. */
const OWN = import.meta.dirname;

type Read = Found & { factory: ExtensionFactory };
type Problem = { name: string; error: string };

/** Does `work` for each extension, and goes on without the ones that fail or take too long. */
async function forEach<Each extends Found, Made>(all: Each[], work: (each: Each) => Promise<Made>) {
  const made: Made[] = [];
  const errors: Problem[] = [];
  for (const each of all) {
    const patience = new AbortController();
    const late = delay(PATIENCE, undefined, { signal: patience.signal }).then(() => {
      throw Error(`It did not finish loading in ${PATIENCE / 1000} seconds.`);
    });
    try {
      made.push(await Promise.race([work(each), late]));
    } catch (error) {
      errors.push({ name: each.name, error: reason(error) });
    } finally {
      patience.abort();
    }
  }
  return { made, errors };
}

/** Reads extensions from their files, as Pi's own loader does. */
async function readExtensions(found: Found[]) {
  const jiti = createJiti(import.meta.url, {
    moduleCache: false,
    virtualModules: shared(await modulesOfPi()),
    tryNative: false,
  });
  return forEach(found, async (each): Promise<Read> => {
    const factory = await jiti.import<ExtensionFactory>(realpathSync(each.path), { default: true });
    if (typeof factory !== 'function') throw Error('It has no function as its default export.');
    return { ...each, factory };
  });
}

/** Starts extensions for one session. */
async function startExtensions(read: Read[], cwd: string) {
  const events = createEventBus();
  const runtime = createExtensionRuntime();
  const { made, errors } = await forEach(read, ({ factory, path }) =>
    loadExtensionFromFactory(factory, cwd, events, runtime, path),
  );
  return { extensions: made, errors, runtime };
}

/** Pi's runner, whose `ctx` also reaches Roam and follows the folder of the session on screen. */
class Runner extends ExtensionRunner {
  roam!: () => RoamContext;
  folder!: () => string;
  override createContext() {
    return Object.defineProperties(super.createContext(), {
      cwd: { get: this.folder, enumerable: true, configurable: true },
      roam: { get: this.roam, enumerable: true, configurable: true },
    });
  }
}

/** Draws a tool as an extension wants it, and says so when that breaks. */
function guardTool(drawn: ToolRenderers | undefined, broke: (error: unknown) => void) {
  const safe = <Args extends unknown[]>(draw: ((...args: Args) => Component) | undefined) =>
    draw &&
    ((...args: Args) => {
      try {
        return guard(draw(...args), broke);
      } catch (error) {
        broke(error);
        // Pi draws the tool plainly then.
        throw error;
      }
    });
  return drawn && { ...drawn, renderCall: safe(drawn.renderCall), renderResult: safe(drawn.renderResult) };
}

/** Runs Pi extensions in the terminal: those of the Pi Roam plugins that are on, and the person's own. */
export class Extensions {
  readonly #app: App;
  #runner: Runner | undefined;
  #loads = 0;
  #session: SessionId | undefined;
  #busy = false;
  /** What is on screen, and while a session ends for the extensions, still that one. */
  #visit: Visit | undefined;
  #names = new Map<string, string>();
  /** The real files of the extensions, with their names. */
  #files: Found[] = [];
  /** Events, and what extensions ask of the session, each in the order they came. */
  #events = Promise.resolve();
  #asked = Promise.resolve();
  /** From an extension's message until the agent is seen to work on it. */
  #starting = false;
  #idle: (() => void)[] = [];

  constructor(app: App) {
    this.#app = app;
  }

  /** The commands they add, as `/` offers them. */
  commands: readonly Listed[] = [];
  shortcuts: readonly { key: string; description: string }[] = [];

  get loaded() {
    return !!this.#read;
  }

  /** Loads every extension again and says what did not work. */
  async load(loaded = () => {}) {
    const { current, ui } = this.#app;
    const load = ++this.#loads;
    const found = [
      // Someone who does not own this Roam sees no plugins, and an older one may not tell.
      ...(await Promise.resolve()
        .then(() => pluginExtensions(current.client))
        .catch(() => [])),
      ...ownExtensions(),
    ];
    if (load !== this.#loads || current.closed || (!found.length && !this.loaded)) return loaded();
    this.#names = new Map(found.map(({ path, name }) => [path, name]));
    this.#files = found.flatMap(({ path, name }) =>
      existsSync(path) ? [{ path: realpathSync(path), name }] : [],
    );
    // An extension may break while others still load.
    this.forget();
    if (found.length) process.on('uncaughtException', this.#caught);
    const { made, errors } = found.length ? await readExtensions(found) : { made: [], errors: [] };
    if (load !== this.#loads || current.closed) return;
    await this.#after(async () => {
      const again = this.loaded;
      if (again) await this.#leave('reload');
      this.#read = found.length ? made : undefined;
      errors.push(...(await this.#start()));
      const problems = [...errors.map(({ name, error }) => `**${name}**: ${error}`), ...this.#unused()];
      loaded();
      if (problems.length) ui.tell('Extensions', problems.map((problem) => `- ${problem}`).join('\n'));
      await this.#begin(again ? 'reload' : 'startup', this.#busy);
    });
  }

  /** The extensions as read from their files. Nothing while there are none. */
  #read: Read[] | undefined;

  /** Runs the extensions anew, as Pi does for every session: nothing they held of the last one stays. */
  async #start(): Promise<Problem[]> {
    this.#runner = undefined;
    if (!this.#read) {
      this.#extend();
      return [];
    }
    const { extensions, errors, runtime } = await startExtensions(this.#read, this.#folder());
    const runner = new Runner(
      extensions,
      runtime,
      this.#folder(),
      Object.assign(SessionManager.inMemory(this.#folder()), {
        getSessionId: () => this.#shown?.session?.id ?? '',
      }),
      new Proxy({}, { get: () => agentOnly('ctx.modelRegistry') }) as never,
    );
    this.#started = extensions;
    this.#bind(runner);
    this.#runner = runner;
    this.#extend();
    return errors;
  }

  #started: Extension[] = [];

  /** Says what the extensions add that does nothing in a terminal. */
  #unused(): string[] {
    const runner = this.#runner;
    if (!runner) return [];
    const taken = new Set(this.#app.commands.map(({ name }) => name));
    const problems = this.#started.flatMap((extension) => {
      const name = this.#name(extension.path);
      const unused = [
        ...[...extension.tools.keys()].map((tool) => `tool \`${tool}\``),
        ...[...extension.handlers.keys()]
          .filter((event) => !EVENTS.has(event))
          .map((event) => `\`${event}\``),
      ];
      return [
        ...(unused.length
          ? [
              `**${name}**: these belong to the agent and do nothing here. Put them in the worker.ts or server.ts of a Pi Roam plugin: ${unused.join(', ')}`,
            ]
          : []),
        ...[...extension.commands.keys()]
          .filter((command) => taken.has(command))
          .map((command) => `**${name}**: loom has its own \`/${command}\``),
      ];
    });
    // The runner finds clashes when it is asked for the shortcuts.
    runner.getShortcuts(keys.getEffectiveConfig());
    return [...problems, ...runner.getShortcutDiagnostics().map(({ message }) => message)];
  }

  /** Runs an extension's command. Answers whether there is one of that name. */
  async run(name: string, argument: string): Promise<boolean> {
    const runner = this.#runner;
    const command = runner?.getCommand(name);
    if (!runner || !command) return false;
    try {
      await command.handler(argument, runner.createCommandContext());
    } catch (error) {
      throw this.#named(error, command.sourceInfo.path);
    }
    return true;
  }

  /** Follows the session on screen and whether its agent works. */
  working(busy: boolean, session?: SessionId): Promise<void> {
    const before = this.#visit;
    this.#visit = this.#app.current.visit;
    // A draft that became a session with its first message is the same chat.
    const same = session === this.#session || (session && before?.made?.id === session);
    const moved = !same;
    const was = !moved && this.#busy;
    this.#session = session;
    this.#busy = busy;
    // A session that has just opened says that it is idle before a message in it starts the agent.
    if (busy || was) this.#starting = false;
    this.#settle();
    return this.#after(async () => {
      if (moved && this.#runner) {
        const reason = session ? 'resume' : 'new';
        await this.#leave(reason, before);
        for (const { name, error } of await this.#start())
          this.#app.current.report(Error(`${name}: ${error}`));
        // Opening a session clears the line that extensions speak on.
        await this.#app.current.free();
        await this.#begin(reason, busy);
      } else await this.#tellWork(busy);
    });
  }

  /** Does something after what the extensions still have to hear of. */
  #after(work: () => Promise<void>): Promise<void> {
    return (this.#events = this.#events.then(work).catch((error) => this.#app.current.report(error)));
  }

  /** Tells the extensions of an event, and goes on without the one that takes too long with it. */
  async #tell(event: Parameters<Runner['emit']>[0]) {
    const patience = new AbortController();
    await Promise.race([
      this.#runner?.emit(event),
      delay(ANSWER, undefined, { signal: patience.signal, ref: false }).catch(() => {}),
    ]);
    patience.abort();
  }

  async #begin(reason: 'startup' | 'reload' | 'new' | 'resume', busy: boolean) {
    this.#toldBusy = false;
    await this.#tell({ type: 'session_start', reason });
    await this.#tellWork(busy);
  }

  /** Whether the extensions heard the agent start in this session, and not yet that it is done. */
  #toldBusy = false;
  async #tellWork(busy: boolean) {
    if (busy === this.#toldBusy) return;
    this.#toldBusy = busy;
    await this.#tell(busy ? { type: 'agent_start' } : { type: 'agent_settled', aborted: false });
  }

  #settle() {
    if (!this.#busy && !this.#starting) for (const settle of this.#idle.splice(0)) settle();
  }

  async close() {
    await this.#tell({ type: 'session_shutdown', reason: 'quit' });
  }

  /** Stops taking the errors of what extensions left running, which may break until the process ends. */
  forget() {
    process.off('uncaughtException', this.#caught);
  }

  /** Ends the session for the extensions and clears what they drew. */
  async #leave(why: 'reload' | 'new' | 'resume', visit?: Visit) {
    this.#leaving = visit;
    await this.#tell({ type: 'session_shutdown', reason: why });
    this.#leaving = undefined;
    this.#runner?.invalidate(STALE);
    this.#app.ui.extensions.reset();
  }

  /** What the extensions see as the session on screen: the one that ends, while they hear of its end. */
  #leaving: Visit | undefined;
  get #shown() {
    return this.#leaving ?? this.#app.current.visit;
  }

  #name(path: string) {
    return this.#names.get(path) ?? path;
  }

  /**
   * An error nobody caught. One of an extension, such as in its timer, is told and Loom goes on: the agent and the
   * chat do not depend on it. One thrown by Loom's own code ends Loom, as it does without extensions.
   */
  #caught = (error: unknown, origin?: string) => {
    const { current, ui } = this.#app;
    // Something of the last session that an extension left running. It has nobody to tell anymore.
    if (error instanceof Error && error.message === STALE) return;
    const stack = stackOf(error);
    if (this.#fileIn(stack) || origin === 'unhandledRejection' || !stack.includes(OWN))
      return current.report(this.#named(error));
    ui.close();
    console.error(error);
    process.exit(1);
  };

  /** The extension whose code shows in a stack. */
  #fileIn(stack: string) {
    return (
      this.#files.find(({ path }) => stack.includes(path)) ??
      this.#files.find(({ path }) => stack.includes(dirname(path)))
    );
  }

  /** An error with the name of the extension it came from, when that is known. */
  #named = (error: unknown, path?: string): Error => {
    const name = (path && this.#names.get(path)) ?? this.#fileIn(stackOf(error))?.name;
    return Error(name ? `${name}: ${reason(error)}` : reason(error), { cause: error });
  };

  #folder() {
    return this.#shown?.details?.location?.folder || this.#app.cwd;
  }

  /** Hands the shell what the extensions add. */
  #extend() {
    const runner = this.#runner;
    const told = new Set<string>();
    /** Says once what broke, after the frame that is being drawn. */
    const broke = (error: unknown) => {
      const { message } = this.#named(error);
      if (!told.has(message)) setImmediate(() => this.#app.current.report(Error(message)));
      told.add(message);
    };
    const { ui, current } = this.#app;
    const own = new Set(this.#app.commands.map(({ name }) => name));
    this.commands = (runner?.getRegisteredCommands() ?? [])
      .filter(({ invocationName }) => !own.has(invocationName))
      .map(({ invocationName: name, description, getArgumentCompletions, sourceInfo }): Listed => ({
        name,
        description: description || 'From an extension',
        completes: async (prefix) => {
          try {
            const items = await getArgumentCompletions?.(prefix);
            return Array.isArray(items) ? items.filter((item) => typeof item?.value === 'string') : null;
          } catch (error) {
            current.report(this.#named(error, sourceInfo.path));
            return null;
          }
        },
      }));
    const shortcuts = new Map<KeyId, () => void>();
    const bound = runner?.getShortcuts(keys.getEffectiveConfig()) ?? new Map<KeyId, ExtensionShortcut>();
    this.shortcuts = [...bound].map(([key, { description }]) => ({
      key,
      description: description || 'From an extension',
    }));
    for (const [key, { handler, extensionPath }] of bound)
      shortcuts.set(key, () => {
        void (async () => handler(runner!.createContext()))().catch((error) =>
          current.report(this.#named(error, extensionPath)),
        );
      });
    ui.extensions.add({
      commands: this.commands,
      shortcuts,
      named: this.#named,
      // Pi goes on without what breaks here, and says nothing.
      markdown: (runner?.getMarkdownTransformers() ?? []).map((transform) => (markdown, context) => {
        try {
          return transform(markdown, context);
        } catch (error) {
          broke(error);
          return markdown;
        }
      }),
      tool(name, base) {
        const own = base();
        try {
          const drawn = runner ? runner.resolveToolRenderers(name, () => own) : own;
          return drawn === own ? own : guardTool(drawn, broke);
        } catch (error) {
          broke(error);
          return own;
        }
      },
    });
  }

  /** Connects what an extension may ask of Pi to the session on screen. */
  #bind(runner: Runner) {
    const app = this.#app;
    const { current, ui, settings } = app;
    const shown = () => this.#shown;
    const details = () => shown()?.details;
    const later = (work: () => Promise<unknown>) => {
      this.#asked = this.#asked
        .then(() => current.free())
        .then(work)
        .then(
          () => {},
          (error) => current.report(error),
        );
      return this.#asked;
    };
    const send: ReplacedSessionContext['sendUserMessage'] = async (content, options) => {
      const text =
        typeof content === 'string'
          ? content
          : content
              .map((part) => {
                if (part.type !== 'text') throw Error('loom sends text only from an extension.');
                return part.text;
              })
              .join('\n');
      this.#starting = true;
      const over = () => {
        this.#starting = false;
        this.#settle();
      };
      await later(async () => {
        try {
          await (options?.expandPromptTemplates
            ? execute(app, text, options.deliverAs)
            : current.alone(() => current.send(text, options?.deliverAs)));
        } catch (error) {
          over();
          throw error;
        }
        setTimeout(over, START).unref();
      });
    };
    const command = (text: string) => later(() => execute(app, text));
    const thinking = () => (details()?.thinking ?? 'off') as never;
    runner.roam = () => {
      const { host, ctx } = current.client;
      const now = details();
      return {
        host,
        context: ctx,
        ...(now && !isDraft(now) && { session: now.session, conversation: now.conversation }),
      };
    };
    runner.folder = () => this.#folder();
    runner.onError(({ extensionPath, error }) =>
      current.report(Error(`${this.#name(extensionPath)}: ${error}`)),
    );
    runner.bindCore(
      {
        sendMessage: agentOnly('pi.sendMessage'),
        sendUserMessage: (content, options) => void send(content, options),
        appendEntry: agentOnly('pi.appendEntry'),
        appendUsage: agentOnly('pi.appendUsage'),
        setSessionName: (name) => command(`/name ${name}`),
        getSessionName: () => shown()?.session?.name || undefined,
        setLabel: agentOnly('pi.setLabel'),
        getActiveTools: agentOnly('pi.getActiveTools'),
        getAllTools: agentOnly('pi.getAllTools'),
        getSettings: () => settings.getSettings(),
        setActiveTools: agentOnly('pi.setActiveTools'),
        refreshTools() {},
        getCommands: () =>
          runner.getRegisteredCommands().map(({ invocationName, description, sourceInfo }) => ({
            name: invocationName,
            description,
            source: 'extension',
            sourceInfo,
          })),
        async setModel({ provider, id }) {
          let taken = false;
          await current.free();
          await current.alone(async () => {
            const { client, visit } = current;
            if (!visit?.details) return;
            const entries = await models(client, visit.details);
            const names = piProviders(entries);
            const entry = entries.find((each) => names.get(each.provider) === provider && each.model === id);
            if (!entry) return;
            await setModel(client, visit.details, entry.key);
            await current.refresh(visit);
            visit.facts ??= await modelFacts(client, visit.details);
            taken = true;
          });
          return taken;
        },
        getThinkingLevel: thinking,
        setThinkingLevel: (level) => command(`/thinking ${level}`),
      },
      {
        getModel() {
          const facts = shown()?.facts;
          // Roam keeps the rest of Pi's model, such as its address and prices, to itself.
          return (
            facts &&
            ({
              provider: facts.piProvider,
              id: facts.model,
              name: facts.model,
              reasoning: facts.thinkingLevels.length > 1,
              contextWindow: facts.contextWindow,
            } as never)
          );
        },
        getScopedModels: () => [],
        isIdle: () => !this.#busy && !this.#starting,
        isProjectTrusted: () => false,
        getSignal: () => undefined,
        // After the messages that the extension sent before.
        abort: () => void this.#asked.then(() => current.abort()).catch((error) => current.report(error)),
        hasPendingMessages: () => ui.extensions.queued(),
        shutdown: () => app.quit(),
        getContextUsage: () => ui.extensions.contextUsage(),
        compact: (options) => command(`/compact ${options?.customInstructions ?? ''}`),
        getSystemPrompt: agentOnly('ctx.getSystemPrompt'),
      } as Parameters<ExtensionRunner['bindCore']>[1],
      {
        registerProvider: agentOnly('pi.registerProvider'),
        registerNativeProvider: agentOnly('pi.registerProvider'),
        unregisterProvider: agentOnly('pi.unregisterProvider'),
        registerVirtualModel: agentOnly('pi.registerVirtualModel'),
        unregisterVirtualModel: agentOnly('pi.unregisterVirtualModel'),
      },
    );
    runner.bindCommandContext({
      waitForIdle: () =>
        this.#busy || this.#starting ? new Promise((resolve) => this.#idle.push(resolve)) : Promise.resolve(),
      newSession: async ({ setup, withSession } = {}) => {
        if (setup) agentOnly('newSession({ setup })')();
        await current.free();
        await execute(app, '/new');
        await this.#events;
        await withSession?.(
          Object.assign((this.#runner ?? runner).createCommandContext(), {
            sendUserMessage: send,
            sendMessage: async () => agentOnly('ctx.sendMessage')(),
          }),
        );
        return { cancelled: false };
      },
      fork: async () => agentOnly('ctx.fork')(),
      navigateTree: async () => agentOnly('ctx.navigateTree')(),
      switchSession: async () => agentOnly('ctx.switchSession')(),
      reload: () => this.load(),
    });
    runner.setUIContext(ui.extensions.context, 'tui');
  }
}
