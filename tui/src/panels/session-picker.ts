import { getKeybindings } from '@earendil-works/pi-tui';
import { type KeybindingsManager, SessionSelectorComponent } from '../pi.ts';
import type { SessionId } from '@earendil-works/pi-roam/v1';
import type { Session } from '../types.ts';
import type { Panel } from './panel.ts';
import { reason } from '../text.ts';

type Row = Awaited<ReturnType<ConstructorParameters<typeof SessionSelectorComponent>[0]>>[number];
/** How long to wait for the next key before asking Roam, in milliseconds. */
const SEARCH_DELAY = 150;

/** What the picker needs of Roam: the sessions, and the two changes it offers. */
export type Sessions = {
  /** Every session the person may open, and whether each belongs to the project they are working in. */
  list(): Promise<{ session: Session; here: boolean }[]>;
  /** The sessions whose messages hold every word of `query`. */
  search(query: string): Promise<SessionId[]>;
  rename(id: SessionId, name: string): Promise<void>;
  /** Roam archives where Pi deletes: the session comes back from Roam's Archive. */
  archive(id: SessionId): Promise<void>;
};

/** What ended the picker: a session to open, a wish to leave Loom, or nothing. */
type Picked = { open: Session } | 'exit' | undefined;

/**
 * Pi's `/resume` over Roam's sessions: this project's first, Tab for all, with Pi's search, sort, named-only filter
 * and rename. Its delete key archives.
 */
export async function pickSession(
  roam: Sessions,
  show: Panel,
  current?: SessionId,
  say: (text: string) => void = () => {},
): Promise<Picked> {
  for (;;) {
    let found: { session: Session; here: boolean }[] = [];
    // Pi keeps the list of this project and the list of all, and shows either without loading it again.
    const lists = new Map<boolean, Row[]>();
    let timer: NodeJS.Timeout | undefined;
    // Pi searches the text of messages it has read from disk. Roam searches them itself and says only where, so
    // a session it finds is given the words asked for as its text.
    let said = { query: '', ids: new Set<string>() };
    const tell = () => {
      for (const row of [...lists.values()].flat())
        row.allMessagesText = `${row.name ?? ''}\n${said.ids.has(row.id) ? said.query : ''}`;
    };
    const load = (all: boolean) => async () => {
      found = await roam.list();
      const rows = found
        .filter(({ here }) => all || here)
        .map(({ session }) => ({
          path: session.id,
          id: session.id,
          cwd: session.project || 'Global',
          // Pi's named-only filter leaves out a session without one.
          ...(session.name && { name: session.name }),
          created: new Date(session.updated),
          modified: new Date(session.updated),
          // Roam does not say how many messages a session holds, and Pi prints this number: print nothing.
          messageCount: { toString: () => '' } as never as number,
          firstMessage: session.name || 'New session',
          allMessagesText: '',
        }));
      lists.set(all, rows);
      tell();
      return rows;
    };
    const result = await show<Picked | 'again'>((tui, finish) => {
      const picker = new SessionSelectorComponent(
        load(false),
        load(true),
        (id) => finish({ open: found.find(({ session }) => session.id === id)!.session }),
        () => finish(),
        () => finish('exit'),
        () => tui.requestRender(),
        {
          // Pi does not catch what this throws, so a refusal would end Loom.
          renameSession: (id, name) =>
            roam.rename(id as SessionId, (name ?? '').trim()).catch((error) => say(reason(error))),
          keybindings: getKeybindings() as KeybindingsManager,
        },
        current,
      );
      const list = picker.getSessionList();
      // The list keeps what was typed to itself.
      const { searchInput, filterSessions } = list as unknown as {
        searchInput: { getValue(): string };
        filterSessions(query: string): void;
      };
      const typed = () => searchInput.getValue().trim();
      const handle = list.handleInput.bind(list);
      list.handleInput = (data) => {
        const before = typed();
        handle(data);
        const query = typed();
        if (query === before) return;
        clearTimeout(timer);
        if (query.length < 2 || query.startsWith('re:')) return;
        timer = setTimeout(async () => {
          // Without an answer the names are still searched.
          const ids = await roam.search(query.replaceAll('"', ' ')).catch(() => []);
          if (typed() !== query) return;
          said = { query, ids: new Set(ids) };
          tell();
          filterSessions.call(list, searchInput.getValue());
          tui.requestRender();
        }, SEARCH_DELAY);
      };
      // Pi's own delete removes a session file. Roam's sessions are archived instead, then the list is read again.
      list.onDeleteSession = async (id) => {
        try {
          await roam.archive(id as SessionId);
          say('Archived · /restore brings it back');
          finish('again');
        } catch (error) {
          say(reason(error));
          tui.requestRender();
        }
      };
      return picker;
    });
    clearTimeout(timer);
    if (result !== 'again') return result;
  }
}
