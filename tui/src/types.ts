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
/** `project` is empty for a session in Global. */
export type Session = { id: SessionId; name: string; project: string; updated: number };
export type Detail = Target & {
  location: Location | null;
  model: string;
  thinking: string;
  autoCompact: boolean;
};
/** A session that is not made until its first message: where it goes and what it starts with. */
export type Draft = Omit<Detail, keyof Target> & {
  /** The project it goes in, or Global when its folder has none. */
  place: WorkspaceId;
  /** That project's name. Empty in Global. */
  project: string;
  /** Where Roam will make a new empty folder for it. Until then its location names no folder. */
  scratch?: string;
  /** The model chosen here, instead of the project's. */
  picked?: { provider: ProviderId; model: ModelId; thinking: string };
  folders: string[];
};
type Message = NonNullable<EntryRecord['model']>[number];
export type ToolResult = Extract<Message, { role: 'toolResult' }>;
/** One entry of a conversation in the shape of Pi's session entries, which its tree browser draws. */
export type Outline =
  | {
      type: 'message';
      id: string;
      timestamp: string;
      message: Message;
      /** Who sent it, when it was not a person. */
      from?: Exclude<InputAuthor, { kind: 'person' }>;
    }
  | { type: 'compaction'; id: string; timestamp: string; summary: string; tokensBefore: number };
/** Token counts as Pi and Roam record them for a reply, or summed over several. */
export type Usage = {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  totalTokens: number;
};
/** A helper the session's agent started, in a conversation of its own. */
export type Subagent = {
  conversation: ConversationKey;
  name: string;
  /** What it was last asked, once its conversation is read. */
  task: string;
  state: 'running' | 'answered' | 'failed' | 'stopped';
  /** Why it failed. */
  reason?: string;
  startedAt: number;
  /** Unknown for one that was not seen running. */
  endedAt?: number;
  /** How many times it has gone to its tools in this run. */
  rounds: number;
  /** What it is doing now, while it runs. */
  step?: Static<typeof Step>;
  usage?: Usage;
};
/** An open conversation as Roam tells it. */
export type Conversation = {
  said: Outline[];
  /** What the agent does now, and why its last run failed. */
  live: LiveState;
  /** Messages that wait for the agent. */
  queued: { steer: string[]; followUp: string[] };
  /** Everything the conversation has used. */
  usage?: Usage;
  canSend: boolean;
  canStop: boolean;
};
/** A model a session may use. `key` is what Loom stores: Roam's provider id and the model's own id. */
export type ModelEntry = {
  key: string;
  provider: ProviderId;
  providerName: string;
  model: ModelId;
  name: string;
  /** `off` alone for a model that does not reason. */
  thinkingLevels: readonly ThinkingLevel[];
  contextWindow: number;
};
/** What the footer shows of the session's model. */
export type ModelFacts = {
  model: string;
  provider: string;
  /** What Pi calls that provider. */
  piProvider: string;
  providers: number;
  thinkingLevels: ModelEntry['thinkingLevels'];
  contextWindow: number;
};
