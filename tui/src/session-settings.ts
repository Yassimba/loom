import type { ConversationKey } from '@earendil-works/pi-roam/v1/harness';
import type { Link } from './link.ts';
import { saveFolders, sessionFolders } from './roam/folders.ts';
import { setModel } from './roam/models.ts';
import { renameSession } from './roam/session-actions.ts';
import { createSession, detail, listSessions, setAutoCompact } from './roam/sessions.ts';
import { isDraft } from './roam/things.ts';
import { reason } from './text.ts';
import type { Client, Detail, Draft, Session, Settings } from './types.ts';

type Name = keyof Settings;
type Outcome = { refused: Set<Name> };

const ORDER = ['model', 'autoCompact', 'folders', 'name'] as const satisfies Name[];

export type Told = {
  /** What the person sees may differ from what they chose last. */
  changed(): void;
  error(text: string): void;
};

/**
 * The settings of one session, from draft on. What a person chooses shows at once and stays chosen until Roam has
 * it or refuses it, also while the session is made or the connection is lost.
 */
export class SessionSettings {
  readonly #link: Link;
  readonly #told: Told;
  readonly #subagent?: ConversationKey;
  readonly #origin: string;
  #confirmed: Detail | Draft;
  #session?: Session;
  #made?: Session;
  #chosen: Partial<Settings>;
  #writing?: Promise<Outcome>;
  #writes = 0;

  constructor(
    link: Link,
    told: Told,
    { session, subagent, details }: { session?: Session; subagent?: ConversationKey; details: Detail | Draft },
  ) {
    this.#link = link;
    this.#told = told;
    this.#origin = link.origin;
    this.#session = session;
    this.#subagent = subagent;
    this.#confirmed = details;
    this.#chosen = isDraft(details) ? { ...details.chosen } : {};
  }

  /** What is chosen, over what Roam has. */
  get details(): Detail | Draft {
    const { model, autoCompact } = this.#chosen;
    return {
      ...this.#confirmed,
      ...(model && { model: model.key, thinking: model.thinking }),
      ...(autoCompact !== undefined && { autoCompact }),
      ...(isDraft(this.#confirmed) && { chosen: { ...this.#chosen } }),
    };
  }

  get session(): Session | undefined {
    return this.#session && { ...this.#session, name: this.name };
  }

  get name() {
    return this.#chosen.name ?? this.#session?.name ?? '';
  }

  /** Whether Roam already made the session, even if Loom could not read it yet. */
  get begun() {
    return !!this.#made;
  }

  async folders(): Promise<string[]> {
    if (this.#chosen.folders) return this.#chosen.folders;
    return isDraft(this.#confirmed) ? [] : sessionFolders(this.#link.client, this.#confirmed);
  }

  /** Gives false when Roam refuses the change. The person has been told why then. */
  async choose(change: Partial<Settings>): Promise<boolean> {
    const names = ORDER.filter((name) => name in change);
    // Offline, someone else may have changed what Roam had, so an old value is a choice too.
    const known = isDraft(this.#confirmed) || this.#online;
    if (names.every((name) => known && !(name in this.#chosen) && this.#has(name, change))) return true;
    Object.assign(this.#chosen, change);
    const { refused } = await this.#write();
    return !names.some((name) => refused.has(name));
  }

  /** Makes the session of a draft with what is chosen. After a lost connection, call it again to go on. */
  async make() {
    if (!isDraft(this.#confirmed)) return;
    this.#made ??= await createSession(this.#link.client, this.details as Draft);
    this.#confirmed = await detail(this.#link.client, this.#made.id);
    this.#session = this.#made;
    for (const name of ORDER) if (this.#has(name, this.#chosen)) delete this.#chosen[name];
  }

  /** Waits until Roam has every choice, and throws if it refuses one that matters for an answer. */
  async settle() {
    const { refused } = await this.#write();
    if ([...refused].some((name) => name !== 'name'))
      throw Error('Your message is still in the editor. Press Enter to send it with the settings you see now.');
  }

  async refresh() {
    let details: Detail;
    let rows: Session[];
    let writes: number;
    // What was read during a write may be from before it.
    do {
      await this.#writing;
      if (!this.#session) return;
      writes = this.#writes;
      const { client } = this.#link;
      [details, rows] = await Promise.all([
        detail(client, this.#session.id, this.#subagent),
        listSessions(client),
      ]);
    } while (writes !== this.#writes);
    this.#confirmed = details;
    const now = rows.find(({ id }) => id === this.#session?.id);
    if (now) this.#session = { ...now, name: now.name || this.#session.name };
    this.#told.changed();
  }

  /** The session has this name in Roam now. */
  named(name: string) {
    delete this.#chosen.name;
    if (this.#session) this.#session = { ...this.#session, name };
    this.#told.changed();
  }

  /** False too when Loom moved to another Roam, which does not have this session. */
  get #online() {
    return this.#link.online && this.#link.origin === this.#origin;
  }

  #has(name: Name, { model, autoCompact, name: called }: Partial<Settings>) {
    const now = this.#confirmed;
    if (name === 'model') return model?.key === now.model && model.thinking === now.thinking;
    if (name === 'autoCompact') return autoCompact === now.autoCompact;
    return name === 'name' && called === (this.#session?.name ?? '');
  }

  #write(): Promise<Outcome> {
    if (isDraft(this.#confirmed) || !this.#online || !Object.keys(this.#chosen).length)
      return this.#writing ?? Promise.resolve({ refused: new Set() });
    this.#writing ??= this.#writeAll(this.#confirmed);
    return this.#writing;
  }

  async #writeAll(target: Detail): Promise<Outcome> {
    const refused = new Set<Name>();
    try {
      for (let name; this.#online && (name = ORDER.find((each) => each in this.#chosen)); ) {
        const wanted = { ...this.#chosen };
        const { client } = this.#link;
        const replaced = () => this.#chosen[name!] !== wanted[name!];
        this.#writes++;
        try {
          await write(client, target, name, wanted);
          this.#keep(name, wanted);
          if (!replaced()) delete this.#chosen[name];
        } catch (error) {
          const lost = !this.#online || this.#link.client !== client;
          if (lost || replaced()) continue;
          delete this.#chosen[name];
          refused.add(name);
          this.#told.error(reason(error));
          this.#told.changed();
        }
      }
      return { refused };
    } finally {
      // Not in a `finally` on the promise: a choice made before that ran would wait for the next one.
      this.#writing = undefined;
    }
  }

  #keep(name: Name, { model, autoCompact, name: called }: Partial<Settings>) {
    if (name === 'model') this.#confirmed = { ...this.#confirmed, model: model!.key, thinking: model!.thinking };
    if (name === 'autoCompact') this.#confirmed = { ...this.#confirmed, autoCompact: autoCompact! };
    if (name === 'name' && this.#session) this.#session = { ...this.#session, name: called! };
  }
}

function write(client: Client, target: Detail, name: Name, chosen: Partial<Settings>) {
  switch (name) {
    case 'model':
      return setModel(client, target, chosen.model!);
    case 'autoCompact':
      return setAutoCompact(client, target, chosen.autoCompact!);
    case 'folders':
      return saveFolders(client, target, chosen.folders!);
    case 'name':
      return renameSession(client, target.session, chosen.name!);
  }
}
