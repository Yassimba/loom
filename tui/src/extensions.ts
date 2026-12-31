import { existsSync, readdirSync, realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import type { SessionId } from '@earendil-works/pi-roam/v1';
import type { ConversationKey } from '@earendil-works/pi-roam/v1/harness';
import {
  createJiti,
  type ExtensionFactory,
  ExtensionRunner,
  getAgentDir,
  type InlineExtension,
  modulesOfPi,
} from './pi.ts';
import { type Found, pluginExtensions } from './roam/plugins.ts';
import type { Client } from './types.ts';

/** `ctx.roam` in an extension. Reading it throws while Roam can't be reached. */
export type RoamContext = {
  /** Opens a plugin's contract: `ctx.roam.host.get(MyThing, params, ctx.roam.context)`. */
  host: Client['host'];
  context: Client['ctx'];
  /** Undefined until the first message is sent. */
  session?: SessionId;
  conversation?: ConversationKey;
  /** Switches the screen to another session. */
  open(session: SessionId): Promise<void>;
};

export function giveRoam(roam: () => RoamContext) {
  const { createContext } = ExtensionRunner.prototype;
  ExtensionRunner.prototype.createContext = function () {
    return Object.defineProperty(createContext.call(this), 'roam', {
      get: roam,
      enumerable: true,
      configurable: true,
    });
  };
  return () => {
    ExtensionRunner.prototype.createContext = createContext;
  };
}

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
const shared = (modules: Record<string, unknown>) =>
  new Proxy(modules, {
    has: (ofPi, id) => id in ofPi || /^@earendil-works\/pi-roam\/v1(\/|$)/.test(String(id)),
    get: (ofPi, id: string) => ofPi[id] ?? require(fileURLToPath(import.meta.resolve(id))),
  });

const OF_AGENT = [
  'before_agent_start',
  'context',
  'context_with_system',
  'before_provider_request',
  'before_provider_headers',
  'after_provider_response',
  'provider_stream_event',
  'tool_call',
  'tool_result',
  'session_before_compact',
];

export function agentParts(extension: { tools: Map<string, unknown>; handlers: Map<string, unknown> }) {
  return [
    ...[...extension.tools.keys()].map((tool) => `the tool ${tool}`),
    ...OF_AGENT.filter((event) => extension.handlers.has(event)),
  ];
}

const PATIENCE = 5000;

export async function readExtensions(client?: () => Client): Promise<InlineExtension[]> {
  const found = [
    ...(await Promise.resolve()
      .then(() => (client ? pluginExtensions(client()) : []))
      .catch(() => [])),
    ...ownExtensions(),
  ];
  if (!found.length) return [];
  const jiti = createJiti(import.meta.url, {
    moduleCache: false,
    virtualModules: shared(await modulesOfPi()),
    tryNative: false,
  });
  return found.map(({ path, name }) => {
    let read: Promise<ExtensionFactory> | undefined;
    return {
      name,
      factory: async (pi) => {
        const patience = new AbortController();
        const late = delay(PATIENCE, undefined, { signal: patience.signal }).then(() => {
          throw Error(`loading took longer than ${PATIENCE / 1000} seconds.`);
        });
        const load = async () => {
          read ??= jiti.import<ExtensionFactory>(realpathSync(path), { default: true });
          const factory = await read;
          if (typeof factory !== 'function') throw Error('its default export must be a function.');
          await factory(pi);
        };
        await Promise.race([load(), late]).finally(() => patience.abort());
      },
    };
  });
}
