import type { Context, Host, PiRoamPrincipal, SessionId, WorkspaceId } from '@earendil-works/pi-roam/v1';
import type { ConversationKey, Location } from '@earendil-works/pi-roam/v1/harness';
import type { ModelId, ProviderId } from '@earendil-works/pi-roam/v1/providers';
import type { EntryRecord, NestedToolSlot, ToolSlot } from '@earendil-works/pi-durable';
export type Client = { host: Host<PiRoamPrincipal>; ctx: Context; person?: string };
export type Target = { session: SessionId; conversation: ConversationKey };
export type Session = { id: SessionId; name: string; project: string; updated: number };
export type Detail = Target & {
  location: Location | null;
  model: string;
  thinking: string;
  autoCompact: boolean;
};
/** A session that is not made until its first message: where it goes and what it starts with. */
export type Draft = Omit<Detail, keyof Target> & {
  /** The project it goes in, or Global while its folder has none. */
  place: WorkspaceId;
  project?: string;
  /** The model chosen here, instead of the project's. */
  picked?: { provider: ProviderId; model: ModelId; thinking: string };
  folders: string[];
};
type Message = NonNullable<EntryRecord['model']>[number];
export type ToolCall = {
  id: string;
  args: unknown;
  /** Set once the call has ended. */
  result?: Extract<Message, { role: 'toolResult' }>;
  /** Progress while the call runs. */
  live?: ToolSlot | NestedToolSlot;
};
/** One entry of a conversation in the shape of Pi's session entries, which its tree browser draws. */
export type Outline =
  | { type: 'message'; id: string; timestamp: string; message: Message }
  | { type: 'compaction'; id: string; timestamp: string; summary: string; tokensBefore: number };
type Row = {
  text: string;
  title?: string;
  streaming?: boolean;
  /** Stable for saved messages. Live rows have none. */
  id?: string;
  /** Only a `tool` row has one. */
  tool?: undefined;
};
export type Item =
  | (Row & { kind: 'user' | 'assistant' | 'thinking' | 'error' })
  /** Something Loom says about the conversation itself, such as a context reset. */
  | (Row & { kind: 'note' })
  /** `text` is the summary Roam kept, `tokens` how full the context was before it, when Loom can tell. */
  | (Row & { kind: 'compaction'; tokens?: number })
  /** A tool call with its result or its progress. */
  | (Omit<Row, 'tool'> & { kind: 'tool'; tool: ToolCall });
/** Token counts and cost as Pi and Roam record them for a reply, or summed over several. */
export type Usage = {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  totalTokens: number;
  cost: { total: number };
};
export type View = {
  items: Item[];
  busy: boolean;
  canSend: boolean;
  canStop: boolean;
  /** Messages waiting for the agent, in the order it will take them. */
  queued?: { mode: 'steer' | 'followUp'; text: string }[];
  /** Why the agent is compacting, while that is what it is busy with. */
  compacting?: 'manual' | 'threshold' | 'overflow';
  /** Everything the conversation has spent, and its newest reply's share while that still says how full the context is. */
  usage?: { total: Usage; last?: Usage };
};
/** A model a session may use. `key` is what Loom stores: Roam's provider id and the model's own id. */
export type ModelEntry = {
  key: string;
  provider: ProviderId;
  providerName: string;
  model: ModelId;
  name: string;
  reasoning: boolean;
  contextWindow: number;
};
/** What the footer shows of the session's model. */
export type ModelFacts = {
  model: string;
  provider: string;
  providers: number;
  reasoning: boolean;
  contextWindow: number;
};
export type Chat = {
  submit(
    text: string,
    id: string,
    known?: import('./roam/skills.ts').Known,
    whenBusy?: 'steer' | 'followUp',
    /** Goes first, as it is: an `@` in it names nothing. */
    commandOutput?: string,
  ): Promise<void>;
  /** The loaded conversation as Pi's session tree reads one: its messages in order, oldest first. */
  outline(): Outline[];
  /** The whole conversation, with the pictures tools read, straight from Roam. */
  whole(): Promise<Outline[]>;
  /** What the conversation has used. */
  usage(): Usage;
  /** Draws again, for a setting that says more or less of what is loaded. */
  redraw(): void;
  /** Takes the caller's own queued messages back out of the queue and returns their text. */
  dequeue(): Promise<string>;
  /** Stops the agent. Answers the text of the caller's queued messages, which Roam then takes out of the queue. */
  abort(): Promise<string>;
  /** Settles once the summary is made. `instructions` says what it should keep. */
  compact(instructions?: string): Promise<void>;
  /** What the caller said in the loaded conversation, oldest first. */
  said(): string[];
  earlier(): Promise<void>;
  close(): void;
};
