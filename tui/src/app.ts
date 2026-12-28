import { listSkills, type Skill } from './roam/skills.ts';
import { localFolder } from './roam/sessions.ts';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { connect, SignInRequired } from './roam/connection.ts';
import { execFile } from 'node:child_process';
import { SettingsManager, ThinkingSelectorComponent } from '@earendil-works/pi-coding-agent';
import { realpathSync } from 'node:fs';
import { discover, saved } from './roam/auth.ts';
import { openChat } from './roam/conversation.ts';
import { findFolders, placeFolder, saveFolders, sessionFolders } from './roam/folders.ts';
import {
  listSessions,
  detail,
  latest,
  createSibling,
  createSession,
  models,
  setModel,
  cycleModel,
  cycleThinking,
  readScope,
  saveScope,
  saveThinking,
  setThinking,
  thinkingLevels,
  modelFacts,
} from './roam/sessions.ts';
import { archiveSession, renameSession } from './roam/session-actions.ts';
import { hotkeys, keyName, loadKeys } from './tui/keys.ts';
import { chooseModel, piScope, scopeModels } from './tui/models.ts';
import { pickSession } from './tui/session-picker.ts';
import { shell } from './tui/shell.ts';
import { browse } from './tui/tree.ts';
import type { Chat, Session, Detail, ModelEntry, ModelFacts } from './types.ts';

export type Options = { resume?: boolean; continue?: boolean; session?: string; prompt: string };
const help =
  '/hotkeys lists every shortcut  ·  /new  /resume  /tree  /model  /thinking  /scoped-models  /name  /add-dir  /compact  /quit';
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
export async function run(origin: string, opts: Options) {
  const cwd = realpathSync.native(process.cwd());
  const keyWarning = loadKeys();
  // Set once connected. The screen comes first, so keys typed while Roam answers are not lost to the shell.
  let conn!: Awaited<ReturnType<typeof connect>>;
  let selected: Session | undefined, details: Detail | undefined, chat: Chat | undefined;
  let skills: Promise<Skill[]> = Promise.resolve([]);
  let facts: ModelFacts | undefined;
  // The session's folder when it is on this Mac, and the branch checked out there.
  let here: string | undefined, branch: string | undefined;
  let working = false;
  // What Ctrl+P cycles through in this run; undefined until changed here.
  let scope: string[] | undefined;
  const scopeOf = (entries: ModelEntry[]) => scope ?? readScope() ?? piScope(entries);
  let reconnecting = false;
  let generation = 0,
    stopped = false,
    offline = false,
    occupied = true; // until the first session is open
  let pending: { text: string; id: string; target: string } | undefined;
  const settings = SettingsManager.create(cwd);
  // Pi's `fullscreenExitOutput`: print the conversation into the shell on exit, or only how to get back to it.
  const hint = settings.getTuiMode() === 'fullscreen' && settings.getFullscreenExitOutput() === 'resume-hint';
  const ui = shell(
    {
      submit: execute,
      run(action) {
        if (action === 'quit') quit();
        else if (action === 'abort') void chat?.abort().catch(report);
        else void execute('/' + action).catch(report);
      },
    },
    undefined,
    // The screen behaves as the person's Pi does: fullscreen or not, thinking folded or not.
    {
      thinking: !settings.getHideThinkingBlock(),
      ...(settings.getTuiMode() === 'fullscreen' && {
        fullscreen: {
          scrollbar: settings.getFullscreenScrollbar(),
          copyOnSelect: settings.getFullscreenCopyOnSelect(),
          wheelScrollLines: settings.getFullscreenWheelScrollLines(),
          leaveNothing: hint,
        },
      }),
    },
  );
  function report(error: unknown) {
    if (!stopped) ui.status(message(error));
  }
  function quit() {
    if (stopped) return;
    stopped = true;
    generation++;
    chat?.close();
    ui.close();
    conn?.close();
    if (hint && selected) console.log(`Resume this session with: loom --session ${selected.id}`);
  }
  process.once('SIGTERM', quit);
  process.once('SIGHUP', quit);
  process.once('SIGINT', quit);
  function footer() {
    ui.footer({
      folder: details?.location?.folder ?? cwd,
      branch,
      // Roam's placeholder until the first message names the session.
      name: selected?.name === 'New session' ? '' : selected?.name,
      model: facts?.model ?? details?.model.split('/').slice(1).join('/'),
      provider: facts?.provider,
      providers: facts?.providers,
      reasoning: facts?.reasoning,
      thinking: details?.thinking,
      contextWindow: facts?.contextWindow,
      status: offline ? 'Reconnecting to Roam…' : '',
    });
  }
  /** Fills in what the footer shows of the model, without holding up the conversation. */
  function describeModel() {
    const d = details;
    if (!d) return;
    void modelFacts(conn, d)
      .catch(() => undefined)
      .then((found) => {
        if (details !== d || stopped) return;
        facts = found;
        footer();
      });
  }
  /** Reads the git branch of a session folder on this Mac; the agent may have switched it. */
  function readBranch() {
    const folder = here;
    if (!folder) return;
    execFile('git', ['-C', folder, 'branch', '--show-current'], { timeout: 3000 }, (error, out) => {
      if (folder !== here || stopped) return;
      branch = error ? undefined : out.trim() || undefined;
      footer();
    });
  }
  function lost() {
    if (stopped || offline) return;
    offline = true;
    generation++;
    chat?.close();
    chat = undefined;
    conn.close();
    footer();
    ui.status('Disconnected · preserving your draft');
    if (!reconnecting) void reconnect();
  }
  async function reconnect() {
    reconnecting = true;
    try {
      for (let wait = 500; !stopped; wait = Math.min(wait * 2, 10000)) {
        await delay(wait, undefined, { ref: false });
        if (stopped) return;
        try {
          if (discover() !== origin) {
            ui.status('Roam instance changed · restart loom');
            return;
          }
          const next = await connect(origin, saved(origin), lost);
          if (stopped) {
            next.close();
            return;
          }
          conn = next;
          offline = false;
          if (selected) await attach(selected);
          else {
            footer();
            ui.status('Reconnected · /resume to choose a session');
          }
          if (!offline) return;
        } catch (e) {
          if (!offline) {
            report(e);
            return;
          }
          if (e instanceof SignInRequired) {
            report(e);
            return;
          }
          ui.status('Reconnecting · check Roam or sign in again');
        }
      }
    } finally {
      reconnecting = false;
    }
  }
  async function attach(row: Session) {
    const epoch = ++generation;
    chat?.close();
    chat = undefined;
    selected = row;
    details = undefined;
    facts = here = branch = undefined;
    ui.render({ busy: false, canSend: false, canStop: false, items: [] });
    footer();
    ui.status('Opening…');
    const d = await detail(conn, row.id);
    if (epoch !== generation) return;
    details = d;
    const key = d.session + ':' + d.conversation;
    ui.target(key);
    footer();
    // Conversation updates must never wait for the machine's skill or file catalog.
    skills = listSkills(conn, d).catch((e) => {
      if (epoch === generation) report('Skills unavailable: ' + message(e));
      return [];
    });
    describeModel();
    void Promise.all([skills, localFolder(conn, d).catch(() => undefined)]).then(([available, folder]) => {
      if (epoch !== generation) return;
      ui.target(key, available, folder);
      here = folder;
      readBranch();
    });
    const session = await openChat(
      conn,
      d,
      (view) => {
        if (epoch !== generation) return;
        ui.render(view);
        if (working && !view.busy) readBranch();
        working = view.busy;
      },
      (e) => {
        if (epoch === generation) {
          lost();
          ui.status('Live updates interrupted · reconnecting · ' + message(e));
        }
      },
    );
    if (epoch !== generation) {
      session.close();
      return;
    }
    chat = session;
    footer();
    ui.status('');
  }
  async function resume(rows?: Session[]) {
    const choices = rows ?? (await listSessions(conn));
    if (!choices.length) throw Error('No sessions. Use /new in a Roam project.');
    ui.status('');
    // "This project" is the open session's, or else the one the terminal is in.
    const project = selected?.project ?? (await latest(conn, choices, cwd))?.project;
    const picked = await pickSession(
      {
        list: async () =>
          (await listSessions(conn)).map((session) => ({
            session,
            here: project === undefined || session.project === project,
          })),
        rename: (id, name) => renameSession(conn, id, name),
        archive: (id) => archiveSession(conn, id),
      },
      ui.show,
      selected?.id,
      ui.status,
    );
    if (picked === 'exit') return quit();
    if (stopped || offline) return;
    if (picked) return await attach(picked.open);
    // Nothing opened, but the picker may have renamed the session on screen.
    const current = selected && (await listSessions(conn)).find((s) => s.id === selected?.id);
    if (current) selected = current;
    footer();
  }
  async function refresh() {
    const before = details?.model;
    if (selected) details = await detail(conn, selected.id);
    if (details?.model !== before) facts = undefined; // the old model's context size would mislead
    footer();
    describeModel();
  }
  async function chooseThinking(current: Detail) {
    const reasoning = (await modelFacts(conn, current))?.reasoning;
    let keep = false;
    const level = await ui.show<string>(
      (_, finish) =>
        new ThinkingSelectorComponent(
          current.thinking as never,
          (reasoning ? thinkingLevels : ['off']) as never,
          finish,
          () => finish(),
          // Pi's "set as default": Loom remembers the level for this model.
          (chosen) => {
            keep = true;
            finish(chosen);
          },
        ),
    );
    if (!level || current !== details || offline || stopped) return;
    await setThinking(conn, current, level);
    await refresh();
    if (keep && details) await saveThinking(conn, details);
  }
  async function addDirectory(current: Detail, input: string) {
    let { path, matches = [] } = await findFolders(conn, current, input);
    if (!path) {
      if (!matches.length) throw Error(`No folder found for “${input}”`);
      const picked = await ui.choose('Add folder', matches);
      if (picked === undefined || current !== details || offline || stopped) return;
      path = await placeFolder(conn, current, matches[picked]);
    }
    const paths = await sessionFolders(conn, current);
    if (paths.includes(path) || path === current.location?.folder)
      return ui.status(`Already in context: ${path}`);
    await saveFolders(conn, current, [...paths, path]);
    ui.status(`Added ${path}`);
  }
  async function removeDirectory(current: Detail, input: string) {
    const paths = await sessionFolders(conn, current);
    if (!paths.length) return ui.status('No folders added · /add-dir');
    let path: string | undefined;
    if (input) {
      const wanted = input.replace(/(.)[\\/]+$/, '$1');
      const named = paths.filter((p) => p.split(/[\\/]/).at(-1) === wanted);
      path = paths.find((p) => p === wanted) ?? (named.length === 1 ? named[0] : undefined);
      if (!path) throw Error('No single match. Use the full path from /dirs');
    } else {
      const picked = await ui.choose('Remove from context', paths);
      if (picked === undefined || current !== details || offline || stopped) return;
      path = paths[picked];
    }
    await saveFolders(
      conn,
      current,
      (await sessionFolders(conn, current)).filter((p) => p !== path),
    );
    ui.status(`Removed ${path} from context`);
  }
  async function startHere() {
    const row = await createSession(conn, cwd, async (name) => {
      const answer = await ui.choose(`Create Roam project “${name}” for ${cwd}?`, [
        'Yes, create project and session',
        'No, leave this folder unregistered',
      ]);
      return answer === 0 && !stopped && !offline;
    });
    if (row) await attach(row);
    else ui.status('No project created · /resume to choose a session');
  }
  async function execute(text: string, mode?: 'steer' | 'followUp') {
    if (text.startsWith('/')) text = text.trimEnd();
    if (text === '/quit') {
      quit();
      return;
    }
    if (text === '/status') {
      ui.status(
        selected
          ? `${selected.id} · conversation ${details?.conversation ?? '—'} · ${offline ? 'offline' : chat ? 'watching' : 'not attached'}`
          : 'No active session · /resume',
      );
      return;
    }
    if (text === '/help') {
      ui.status(help);
      return;
    }
    if (text === '/reload') {
      ui.status(loadKeys() || 'Reloaded keybindings.json');
      return;
    }
    if (text === '/hotkeys') {
      ui.tell('Keyboard Shortcuts', hotkeys());
      return;
    }
    if (occupied || offline) throw Error('Please wait for the connection or current action.');
    occupied = true;
    try {
      if (text === '/refresh' && selected) return await attach(selected);
      if (text === '/resume') return await resume();
      if (text.trim() === '/new') {
        if (!selected) return await startHere();
        return await attach(await createSibling(conn, selected.id));
      }
      if (!chat || !details) throw Error('Use /resume or /new to open a session.');
      if (text === '/earlier') return await chat.earlier();
      if (text === '/compact') return await chat.compact();
      if (text === '/dequeue') {
        const queued = await chat.dequeue();
        if (queued) ui.restore(queued);
        else ui.status('No queued messages of yours to take back');
        return;
      }
      if (text === '/next-model' || text === '/previous-model') {
        const current = details;
        const entries = await models(conn, current);
        if (current !== details || offline || stopped) return;
        await cycleModel(conn, current, entries, text === '/next-model' ? 1 : -1, scopeOf(entries));
        return await refresh();
      }
      if (text === '/cycle-thinking') {
        await cycleThinking(conn, details);
        return await refresh();
      }
      if (text === '/thinking') return await chooseThinking(details);
      if (text === '/scoped-models') {
        const entries = await models(conn, details);
        await scopeModels(
          entries,
          scopeOf(entries),
          ui.show,
          (next) => (scope = next),
          (kept) => {
            saveScope(kept);
            ui.status('Saved for later sessions');
          },
        );
        return;
      }
      if (text === '/tree') {
        const entry = await browse(
          chat.outline(),
          details.session + ':' + details.conversation,
          ui.show,
          ui.rows(),
        );
        // Pi would branch here. Roam keeps one line of conversation, so a message of yours comes back to edit.
        if (
          entry?.type === 'message' &&
          entry.message.role === 'user' &&
          typeof entry.message.content === 'string'
        )
          ui.restore(entry.message.content);
        else if (entry)
          ui.status('Roam keeps one line of conversation: pick one of your messages to reuse it');
        return;
      }
      if (text.startsWith('/name ') && selected) {
        const name = text.slice(6).trim();
        if (!name) throw Error('Usage: /name <new name>');
        await renameSession(conn, selected.id, name);
        selected = { ...selected, name };
        return footer();
      }
      const [, command, argument = ''] = text.match(/^\/(add-dir|rm-dir)(?:\s+(.*))?$/) ?? [];
      const folder = argument.replace(/^(["'])(.*)\1$/, '$2');
      if (command === 'add-dir') {
        if (folder) return await addDirectory(details, folder);
        ui.restore('/add-dir ');
        return ui.status('Type a path or a project’s name · Tab opens a folder, Enter picks it');
      }
      if (command === 'rm-dir') return await removeDirectory(details, folder);
      if (text === '/dirs') {
        const paths = await sessionFolders(conn, details);
        return ui.status(paths.join(' · ') || 'No folders added · /add-dir');
      }
      if (text === '/model' || text.startsWith('/model ')) {
        const current = details;
        const entries = await models(conn, current);
        const search = text.slice(6).trim();
        const key = await chooseModel(entries, current.model, scopeOf(entries), search, ui.show);
        if (!key || current !== details || offline || stopped) return;
        await setModel(conn, current, key);
        return await refresh();
      }
      if (text.startsWith('/') && !text.startsWith('/skill:')) throw Error('Unknown command · /help');
      const target = details.session + ':' + details.conversation;
      if (!pending || pending.target !== target || pending.text !== text)
        pending = { target, text, id: randomUUID() };
      const active = chat;
      const available = text.includes('@') || text.startsWith('/skill:') ? await skills : [];
      if (chat !== active || offline || stopped)
        throw Error('Connection changed. Check the conversation before sending again.');
      await active.submit(text, pending.id, available, mode);
      pending = undefined;
    } finally {
      occupied = false;
    }
  }
  footer();
  ui.status('Connecting to Roam…');
  try {
    conn = await connect(origin, saved(origin), lost);
  } catch (error) {
    quit(); // hand the terminal back before the command line reports why
    throw error;
  }
  if (stopped) return conn.close();
  try {
    ui.status('Opening…');
    occupied = true;
    if (opts.resume || opts.session || opts.continue) {
      const rows = await listSessions(conn);
      const row = opts.session
        ? rows.find((r) => r.id === opts.session)
        : opts.continue
          ? await latest(conn, rows, cwd)
          : undefined;
      if (opts.session && !row) throw Error('Session not found · /resume to choose another');
      if (row) await attach(row);
      else await resume(rows);
    } else await startHere();
    occupied = false;
    if (keyWarning && !stopped) ui.status(keyWarning);
    else if (!chat && !stopped && (opts.resume || opts.continue))
      ui.status(`/resume to choose a session · ${keyName('app.exit')} to exit`);
    if (opts.prompt) {
      if (chat) await ui.submit(opts.prompt);
      else ui.draft(opts.prompt);
    }
  } catch (e) {
    if (opts.prompt) ui.draft(opts.prompt);
    report(e);
  } finally {
    occupied = false;
  }
}
