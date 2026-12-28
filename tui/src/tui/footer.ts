import { FooterComponent } from '@earendil-works/pi-coding-agent';
import type { Component } from '@earendil-works/pi-tui';
import type { View } from '../types.ts';
import { line } from './text.ts';
import './tool.ts'; // sets Pi's theme, which the footer's colours come from

/** What the footer says about the session. Roam's words are made safe to print here. */
export type FooterInfo = {
  folder: string;
  branch?: string;
  name?: string;
  /** The model's own ID and its provider's name, as Pi shows them. */
  model?: string;
  provider?: string;
  /** How many providers offer models: Pi names the provider only when there is a choice. */
  providers?: number;
  reasoning?: boolean;
  thinking?: string;
  contextWindow?: number;
  /** Shown on a third line when there is something to say, such as a lost connection. */
  status?: string;
};

const none = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { total: 0 } };

/**
 * Stock Pi's footer over a Roam session. Pi's component reads a local session, so this stands in for one: Roam's
 * usage ledger as a single usage entry, and the newest reply as the message Pi takes the context size from.
 */
export function footer() {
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
          cost: { total: total.cost.total - last.cost.total },
        };
        return [
          { type: 'usage', usage: rest },
          ...(usage?.last ? [{ type: 'message', message: { role: 'assistant', usage: last } }] : []),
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
      // Without a reply since the last compaction nobody knows how full the context is.
      if (!last) return { tokens: null, contextWindow, percent: null };
      const tokens = last.totalTokens || last.input + last.output + last.cacheRead + last.cacheWrite;
      return { tokens, contextWindow, percent: (tokens / contextWindow) * 100 };
    },
    modelRuntime: { isUsingSubscription: () => false },
  };
  const data = {
    getGitBranch: () => (info.branch ? line(info.branch) : null),
    getAvailableProviderCount: () => info.providers ?? 1,
    getExtensionStatuses: () => new Map(info.status ? [['roam', info.status]] : []),
    onBranchChange: () => () => {},
  };
  // The casts: Pi's footer reads only the members above of its session and data provider.
  const component = new FooterComponent(session as never, data as never);
  // Roam decides when to compact, so Pi's "(auto)" would claim something Loom does not know.
  component.setAutoCompactEnabled(false);
  function changed() {
    version++;
    model = info.model
      ? {
          id: line(info.model),
          provider: line(info.provider ?? ''),
          reasoning: info.reasoning,
          contextWindow: info.contextWindow,
        }
      : undefined;
  }
  return {
    component: component as Component,
    info(next: FooterInfo) {
      info = next;
      changed();
    },
    usage(next: View['usage']) {
      if (next === usage) return;
      usage = next;
      changed();
    },
  };
}
