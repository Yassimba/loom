import type {
  Context,
  Host,
  PiRoamPrincipal,
  SessionId,
  Static,
  WorkspaceId,
} from '@earendil-works/pi-roam/v1';
import type {
  ConversationKey,
  InputAuthor,
  Location,
  ThinkingLevel,
} from '@earendil-works/pi-roam/v1/harness';
import type { ModelId, ProviderId } from '@earendil-works/pi-roam/v1/providers';
import type { Step } from '@earendil-works/pi-roam/v1/sessions';
import type { EntryRecord, LiveState } from '@earendil-works/pi-durable';
export type Client = { host: Host<PiRoamPrincipal>; ctx: Context; person?: string };
export type Target = { session: SessionId; conversation: ConversationKey };
export type Session = { id: SessionId; name: string; project: string; updated: number };
export type Detail = Target & {
  location: Location | null;
  model: string;
  thinking: string;
  autoCompact: boolean;
};
export type Draft = Omit<Detail, keyof Target> & {
  place: WorkspaceId;
  project: string;
  scratch?: string;
  chosen?: Partial<Settings>;
};
export type Settings = {
  model: { key: string; thinking: string };
  autoCompact: boolean;
  folders: string[];
  name: string;
};
type Message = NonNullable<EntryRecord['model']>[number];
export type ToolResult = Extract<Message, { role: 'toolResult' }>;
export type Outline =
  | {
      type: 'message';
      id: string;
      timestamp: string;
      message: Message;
      from?: Exclude<InputAuthor, { kind: 'person' }>;
    }
  | { type: 'compaction'; id: string; timestamp: string; summary: string; tokensBefore: number };
export type Usage = {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  totalTokens: number;
};
export type Subagent = {
  conversation: ConversationKey;
  name: string;
  task: string;
  state: 'running' | 'answered' | 'failed' | 'stopped';
  reason?: string;
  startedAt: number;
  endedAt?: number;
  rounds: number;
  step?: Static<typeof Step>;
  usage?: Usage;
};
export type Conversation = {
  said: Outline[];
  live: LiveState;
  queued: { steer: string[]; followUp: string[] };
  usage?: Usage;
  canSend: boolean;
  canStop: boolean;
};
export type ModelEntry = {
  key: string;
  provider: ProviderId;
  providerName: string;
  model: ModelId;
  name: string;
  thinkingLevels: readonly ThinkingLevel[];
  contextWindow: number;
};
export type ModelFacts = {
  model: string;
  provider: string;
  piProvider: string;
  providers: number;
  thinkingLevels: ModelEntry['thinkingLevels'];
  contextWindow: number;
};
