import { FooterComponent } from './pi.ts';
import type { Component } from '@earendil-works/pi-tui';
import type { View } from '../types.ts';
import { line } from './text.ts';

/** What the footer says about the session. Roam's words are made safe to print here. */
export type FooterInfo = {
  folder: string;
  name?: string;
  /** The model's own ID and its provider's name, as Pi shows them. */
  model?: string;
  provider?: string;
  /** How many providers offer models: Pi names the provider only when there is a choice. */
  providers?: number;
  reasoning?: boolean;
  thinking?: string;
  contextWindow?: number;
  /** What the whole session has cost in dollars. */
  cost?: number;
  /** Whether the agent compacts by itself when the context fills up. */
  autoCompact?: boolean;
  /** Shown on a third line when there is something to say, such as a lost connection. */
  status?: string;
};

const none = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0 };

/**
 * Stock Pi's footer over a Roam session. Pi's component reads a local session, so this stands in for one: Roam's
 * usage ledger as a single usage entry, and the newest reply as the message Pi takes the context size from.
 */
export function footer(branch: () => string | null = () => null) {
  let info: FooterInfo = { folder: process.cwd() };
  let usage: View['usage'];
  let version = 0;
  let model: object | undefined;
  const session = {
    sessionManager: {
      getEntryCount: () => version, // Pi recounts when this changes
      getSessionId: () => 'roam',
      getLeafId: () => null,
      getEntries() {
        const { total = none, last = none } = usage ?? {};
        const rest = {
          input: total.input - last.input,
          output: total.output - last.output,
          cacheRead: total.cacheRead - last.cacheRead,
          cacheWrite: total.cacheWrite - last.cacheWrite,
          cost: { total: info.cost ?? 0 },
        };
        return [
          { type: 'usage', usage: rest },
          ...(usage?.last
            ? [{ type: 'message', message: { role: 'assistant', usage: { ...last, cost: { total: 0 } } } }]
            : []),
        ];
      },
      getCwd: () => line(info.folder),
      getSessionName: () => line(info.name ?? ''),
    },
    get model() {
      return model;
    },
    get state() {
      return { model, thinkingLevel: info.thinking };
    },
    getContextUsage() {
      const contextWindow = info.contextWindow ?? 0;
      if (contextWindow <= 0) return undefined;
      const { last } = usage ?? {};
      if (!last) return { tokens: null, contextWindow, percent: null };
      const tokens = last.totalTokens || last.input + last.output + last.cacheRead + last.cacheWrite;
      return { tokens, contextWindow, percent: (tokens / contextWindow) * 100 };
    },
    modelRuntime: { isUsingSubscription: () => false },
  };
  const data = {
    getGitBranch: () => line(branch() ?? '') || null,
    getAvailableProviderCount: () => info.providers ?? 1,
    getExtensionStatuses: () => new Map(info.status ? [['roam', info.status]] : []),
    onBranchChange: () => () => {},
  };
  // Pi's footer takes a whole local session and data provider, and reads only the members given above.
  const component = new FooterComponent(session as never, data as never);
  function changed() {
    version++;
    component.setAutoCompactEnabled(info.autoCompact ?? false);
    model = info.model
      ? {
          id: line(info.model),
          provider: line(info.provider ?? ''),
          reasoning: info.reasoning,
          contextWindow: info.contextWindow,
        }
      : undefined;
  }
  changed();
  return {
    component: component as Component,
    info(next: FooterInfo) {
      info = next;
      changed();
    },
    usage(next: View['usage']) {
      usage = next;
      changed();
    },
  };
}
