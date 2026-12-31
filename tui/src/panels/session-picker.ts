import { getKeybindings } from '@earendil-works/pi-tui';
import { type KeybindingsManager, SessionSelectorComponent } from '../pi.ts';
import type { SessionId } from '@earendil-works/pi-roam/v1';
import type { Session } from '../types.ts';
import type { Panel } from './panel.ts';
import { reason } from '../text.ts';

type Row = Awaited<ReturnType<ConstructorParameters<typeof SessionSelectorComponent>[0]>>[number];
const SEARCH_DELAY = 150;

export type Sessions = {
  list(): Promise<{ session: Session; here: boolean }[]>;
  search(query: string): Promise<SessionId[]>;
  rename(id: SessionId, name: string): Promise<void>;
  archive(id: SessionId): Promise<void>;
};

type Picked = { open: Session } | 'exit' | undefined;

export async function pickSession(
  roam: Sessions,
  show: Panel,
  current?: SessionId,
  say: (text: string) => void = () => {},
): Promise<Picked> {
  for (;;) {
    let found: { session: Session; here: boolean }[] = [];
    // Pi keeps both lists, and shows either without loading it again.
    const lists = new Map<boolean, Row[]>();
    let timer: NodeJS.Timeout | undefined;
    // Pi searches message text, but Roam returns only session ids. So add the query to the text of each session
    // Roam found, which makes Pi match it.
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
          // Pi's named-only filter hides sessions without a name.
          ...(session.name && { name: session.name }),
          created: new Date(session.updated),
          modified: new Date(session.updated),
          // Pi prints this number, but Roam does not send it. Print nothing.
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
          // Pi does not catch this error, so it would end Loom.
          renameSession: (id, name) =>
            roam.rename(id as SessionId, (name ?? '').trim()).catch((error) => say(reason(error))),
          keybindings: getKeybindings() as KeybindingsManager,
        },
        current,
      );
      const list = picker.getSessionList();
      // Private in Pi's list.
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
          const ids = await roam.search(query.replaceAll('"', ' ')).catch(() => []);
          if (typed() !== query) return;
          said = { query, ids: new Set(ids) };
          tell();
          filterSessions.call(list, searchInput.getValue());
          tui.requestRender();
        }, SEARCH_DELAY);
      };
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
