import { SessionSelectorComponent } from './pi.ts';
import type { SessionId } from '@earendil-works/pi-roam/v1';
import type { Session } from '../types.ts';
import type { Panel } from './panel.ts';
import { keys } from './keys.ts';
import { reason } from './text.ts';

/** What the picker needs of Roam: the sessions, and the two changes it offers. */
export type Sessions = {
  /** Every session the person may open, and whether each belongs to the project they are working in. */
  list(): Promise<{ session: Session; here: boolean }[]>;
  rename(id: SessionId, name: string): Promise<void>;
  /** Roam archives where Pi deletes: the session comes back from Roam's Archive. */
  archive(id: SessionId): Promise<void>;
};

/** What ended the picker: a session to open, a wish to leave Loom, or nothing. */
export type Picked = { open: Session } | 'exit' | undefined;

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
    const load = (all: boolean) => async () => {
      found = await roam.list();
      return found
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
          allMessagesText: session.name,
        }));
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
          renameSession: (id, name) => roam.rename(id as SessionId, (name ?? '').trim()),
          keybindings: keys,
        },
        current,
      );
      // Pi's own delete removes a session file. Roam's sessions are archived instead, then the list is read again.
      picker.getSessionList().onDeleteSession = async (id) => {
        try {
          await roam.archive(id as SessionId);
          say('Archived · restore it from Roam’s Archive');
          finish('again');
        } catch (error) {
          say(reason(error));
          tui.requestRender();
        }
      };
      return picker;
    });
    if (result !== 'again') return result;
  }
}
