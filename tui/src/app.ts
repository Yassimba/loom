import { realpathSync } from 'node:fs';
import { getCapabilities } from '@earendil-works/pi-tui';
import { type App, commands, execute, resume } from './commands.ts';
import { Current, type Roam } from './current.ts';
import { Extensions } from './extensions.ts';
import { discover, saved } from './roam/auth.ts';
import { connect } from './roam/connection.ts';
import { draftHere, draftScratch, latest, listSessions } from './roam/sessions.ts';
import { herdr } from './tui/herdr.ts';
import { loadKeys } from './tui/keys.ts';
import { keyDisplayText, SettingsManager } from './tui/pi.ts';
import { shell } from './tui/shell.ts';
import { checkForUpdate } from './update.ts';

type Options = { resume?: boolean; continue?: boolean; scratch?: boolean; session?: string; prompt: string };
const local: Roam = {
  discover,
  connect: async (origin, lost) => connect(origin, saved(origin), lost),
};

/** Runs Loom on the terminal. Settles once the first session or draft is open. */
export async function run(
  origin: string,
  opts: Options,
  roam = local,
  check = checkForUpdate,
  exit = () => process.exit(),
) {
  const cwd = realpathSync.native(process.cwd());
  const keyWarning = loadKeys();
  const settings = SettingsManager.create(cwd);
  const hint = settings.getTuiMode() === 'fullscreen' && settings.getFullscreenExitOutput() === 'resume-hint';
  const ui = shell(
    {
      commands,
      submit: (text, mode) => execute(app, text, mode),
      upload: () => current.uploader(),
      openSubagent(conversation) {
        const session = current.visit?.session;
        if (session) current.alone(() => current.open(session, conversation)).catch((e) => current.report(e));
      },
      stopSubagent: (subagent) => void current.stopSubagent(subagent).catch((e) => current.report(e)),
      run(action) {
        if (action === 'quit') quit();
        else
          (action === 'abort' ? current.abort() : execute(app, '/' + action)).catch((error) =>
            current.report(error),
          );
      },
    },
    undefined,
    settings,
  );
  const pane = herdr();
  const current = new Current(
    origin,
    cwd,
    ui,
    roam,
    () => settings.getShowImages() && !!getCapabilities().images,
    (busy, session) => {
      pane.report(busy, session);
      void extensions.working(busy, session).catch((error) => current.report(error));
    },
  );
  const app = { current, ui, settings, cwd, quit, commands } as App;
  const extensions = (app.extensions = new Extensions(app));
  const signals = ['SIGTERM', 'SIGHUP', 'SIGINT'] as const;
  function quit() {
    if (current.closed) return;
    const session = current.close();
    ui.close();
    pane.release();
    for (const signal of signals) process.off(signal, quit);
    // An extension may leave something running, such as a timer. That must not keep Loom from ending.
    if (extensions.loaded)
      void extensions.close().finally(() =>
        setTimeout(() => {
          extensions.forget();
          exit();
        }, 500).unref(),
      );
    if (hint && session) console.log(`Resume this session with: loom --session ${session.id}`);
  }
  for (const signal of signals) process.once(signal, quit);

  /** Whether the first message goes to what the person asked for, and not to a picker they left. */
  let chosen = !(opts.resume || opts.continue);
  async function open() {
    ui.status('Opening…');
    if (opts.resume || opts.session || opts.continue) {
      const rows = await listSessions(current.client);
      const session = opts.session
        ? rows.find((row) => row.id === opts.session)
        : opts.continue && (await latest(current.client, rows, cwd));
      if (opts.session && !session) throw Error('Session not found · /resume to choose another');
      if (session) await current.open(session);
      if (session || (rows.length && (await resume(app)))) {
        chosen = true;
        return;
      }
    }
    if (!current.closed) {
      const { client } = current;
      await current.prepare(await (opts.scratch ? draftScratch(client) : draftHere(client, cwd)));
    }
  }

  pane.report(false);
  ui.footer({ folder: cwd });
  ui.status('Connecting to Roam…');
  void check(current.closing).then((version) => version && ui.tellUpdate(version));
  let connected = false;
  try {
    await current.start(async () => {
      connected = true;
      await open();
    });
    void extensions.load().catch((error) => current.report(error));
  } catch (error) {
    if (!connected) {
      quit();
      throw error;
    }
    if (opts.prompt) ui.draft(opts.prompt);
    current.report(error);
    return;
  }
  if (current.closed) return;
  if (keyWarning) ui.status(keyWarning);
  else if (!chosen)
    ui.status(`Type to start a new session · /resume to choose one · ${keyDisplayText('app.exit')} to exit`);
  if (!opts.prompt) return;
  if (chosen) await ui.submit(opts.prompt);
  else ui.draft(opts.prompt);
}
