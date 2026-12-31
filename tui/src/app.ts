import { realpathSync } from 'node:fs';
import mermaid from '../../extensions/loom-mermaid/pi.ts';
import { giveRoam } from './extensions.ts';
import { Link, type Roam } from './link.ts';
import { loom } from './loom.ts';
import { initTheme, SettingsManager } from './pi.ts';
import { draftScratch, latest, listSessions } from './roam/sessions.ts';
import { isDraft } from './roam/things.ts';
import { Sessions } from './runtime.ts';
import { Screen } from './screen.ts';
import { reason } from './text.ts';
import { checkForUpdate } from './update.ts';

type Options = { resume?: boolean; continue?: boolean; scratch?: boolean; session?: string; prompt: string };
export async function run(origin: string, opts: Options, roam: Roam, check = checkForUpdate) {
  const link = new Link(origin, roam);
  await link.open();
  try {
    await begin(link, opts, check);
  } catch (error) {
    link.close();
    throw error;
  }
}

async function begin(link: Link, opts: Options, check: typeof checkForUpdate) {
  const cwd = realpathSync.native(process.cwd());

  let screen: Screen;
  const sessions = new Sessions(
    link,
    cwd,
    {
      error: (text) => screen?.showError(text),
      giveBack: (text, from) => sessions.giveBack(text, from, (back) => screen?.giveBack(back)),
      summary: (text, tokensBefore) => screen?.showSummary(text, tokensBefore),
      changed() {
        screen?.showPlace();
        screen?.updateTerminalTitle();
      },
      completions: () => screen?.setupAutocompleteProvider(),
    },
    [],
  );
  const own = loom({ link, sessions, screen: () => screen, cwd });
  sessions.own.push(
    { name: 'loom', factory: own.extension, hidden: true },
    { name: 'mermaid', factory: mermaid, hidden: true },
  );
  link.changed = (state, why) => {
    if (state === 'lost') sessions.current?.disconnected();
    else {
      sessions.current?.reconnected().catch((error) => screen?.showError(reason(error)));
      own.reconnected();
    }
    screen?.showPlace(why && `Reconnecting to Pi Roam… ${why}`);
  };
  const forget = giveRoam(() => {
    const { host, ctx: context } = link.client;
    const { details } = sessions.current;
    return {
      host,
      context,
      ...(!isDraft(details) && { session: details.session, conversation: details.conversation }),
      open: async (id) => {
        const row = (await listSessions(link.client)).find((row) => row.id === id);
        if (!row) throw Error('Session not found. /resume lists the sessions.');
        await sessions.open(row);
      },
    };
  });

  const { client } = link;
  const rows = opts.resume || opts.session || opts.continue ? await listSessions(client) : [];
  const named = opts.session ? rows.find((row) => row.id === opts.session) : undefined;
  if (opts.session && !named) throw Error('Session not found. loom -r lists the sessions.');
  const last = async () => (link.elsewhere ? rows[0] : latest(client, rows, cwd));
  const session = named ?? (opts.continue ? await last() : undefined);
  const first = session ?? (await (opts.scratch ? draftScratch(client) : sessions.fresh(opts.resume || opts.continue)));

  const newer = check(link.closing);
  process.env.PI_SKIP_VERSION_CHECK ??= '1';
  initTheme(SettingsManager.create(cwd).getTheme(), true);
  const runtime = await sessions.start(first);
  const choose = (opts.resume || opts.continue) && !session && rows.length > 0;
  screen = new Screen(
    runtime,
    { initialMessage: choose ? undefined : opts.prompt || undefined },
    link,
    sessions,
  );
  screen.resume = () => void own.resume().catch((error) => screen.showError(reason(error)));
  screen.reread = own.reread;
  screen.leaving = () => {
    own.leave();
    link.close();
    forget();
  };
  void screen.run();
  await screen.init();
  own.sayProblems();
  void newer.then((version) => version && !link.closing.aborted && screen.tellUpdate(version));
  if (opts.continue && !session) screen.showStatus('No chat to continue in this folder');
  if (choose) {
    screen.resume();
    if (opts.prompt) screen.giveBack(opts.prompt);
  }
}
