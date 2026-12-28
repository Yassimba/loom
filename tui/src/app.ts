import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { realpathSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { SettingsManager, ThinkingSelectorComponent } from '@earendil-works/pi-coding-agent';
import { THINKING_LEVELS } from '@earendil-works/pi-roam/v1/harness';
import { discover, saved } from './roam/auth.ts';
import { connect, SignInRequired } from './roam/connection.ts';
import { openChat } from './roam/conversation.ts';
import { findFolders, placeFolder, saveFolders, sessionFolders } from './roam/folders.ts';
import { preferences, saveScope } from './roam/preferences.ts';
import { archiveSession, renameSession } from './roam/session-actions.ts';
import {
  createSession,
  cycleModel,
  cycleThinking,
  detail,
  draftBeside,
  draftHere,
  isDraft,
  latest,
  listSessions,
  localFolder,
  modelFacts,
  models,
  saveThinking,
  setModel,
  setThinking,
} from './roam/sessions.ts';
import { listSkills, parts, type Skill } from './roam/skills.ts';
import { hotkeys, loadKeys } from './tui/keys.ts';
import { chooseModel, piScope, scopeModels } from './tui/models.ts';
import { keyDisplayText } from './tui/pi.ts';
import { pickSession } from './tui/session-picker.ts';
import { shell } from './tui/shell.ts';
import { reason } from './tui/text.ts';
import { browse } from './tui/tree.ts';
import type { Chat, Detail, Draft, ModelEntry, ModelFacts, Session } from './types.ts';

export type Options = { resume?: boolean; continue?: boolean; session?: string; prompt: string };
const help =
  '/hotkeys lists every shortcut  ·  /new  /resume  /tree  /model  /thinking  /scoped-models  /name  /add-dir  /compact  /quit';
const noSession = 'No session yet · your first message starts one';
const keyOf = (d: Detail) => d.session + ':' + d.conversation;

export async function run(origin: string, opts: Options) {
  const cwd = realpathSync.native(process.cwd());
  const keyWarning = loadKeys();
  let conn!: Awaited<ReturnType<typeof connect>>;
  let selected: Session | undefined, details: Detail | Draft | undefined, chat: Chat | undefined;
  let skills: Promise<Skill[]> = Promise.resolve([]);
  let facts: ModelFacts | undefined;
  let here: string | undefined, branch: string | undefined;
  let working = false;
  let scope: string[] | undefined;
  const scopeOf = (entries: ModelEntry[]) => scope ?? preferences().scope ?? piScope(entries);
  let reconnecting = false;
  let generation = 0,
    stopped = false,
    offline = false,
    occupied = true;
  let pending: { text: string; id: string; target: string } | undefined;
  const settings = SettingsManager.create(cwd);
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
    if (!stopped) ui.status(reason(error));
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
      name: selected?.name,
      model: facts?.model ?? details?.model.split('/').slice(1).join('/'),
      provider: facts?.provider,
      providers: facts?.providers,
      reasoning: facts?.reasoning,
      thinking: details?.thinking,
      contextWindow: facts?.contextWindow,
      status: offline ? 'Reconnecting to Roam…' : '',
    });
  }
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
            ui.status(details ? '' : 'Reconnected · /resume to choose a session');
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
  function clear() {
    generation++;
    chat?.close();
    chat = selected = details = facts = here = branch = undefined;
    working = false;
  }
  /** Fills in around the editor what depends on where the session is or will be, as it arrives. */
  function introduce(d: Detail | Draft, key?: string) {
    const epoch = generation;
    ui.target(key);
    footer();
    skills = listSkills(conn, d).catch((e) => {
      if (epoch === generation) report('Skills unavailable: ' + reason(e));
      return [];
    });
    describeModel();
    void Promise.all([skills, localFolder(conn, d).catch(() => undefined)]).then(([available, folder]) => {
      if (epoch !== generation) return;
      ui.target(key, available, folder);
      here = folder;
      readBranch();
    });
  }
  /** Shows a session that is only made at its first message. */
  function prepare(draft: Draft) {
    clear();
    details = draft;
    ui.render({ busy: false, canSend: true, canStop: false, items: [] });
    introduce(draft);
    ui.status('');
  }
  async function attach(row: Session) {
    clear();
    const epoch = generation;
    selected = row;
    ui.render({ busy: false, canSend: false, canStop: false, items: [] });
    footer();
    ui.status('Opening…');
    const d = await detail(conn, row.id);
    if (epoch !== generation) return;
    details = d;
    introduce(d, keyOf(d));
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
          ui.status('Live updates interrupted · reconnecting · ' + reason(e));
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
    const project =
      selected?.project ??
      (details && isDraft(details) ? details.project : undefined) ??
      (await latest(conn, choices, cwd))?.project;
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
    const current = selected && (await listSessions(conn)).find((s) => s.id === selected?.id);
    if (current) selected = current;
    footer();
  }
  async function refresh() {
    const before = details?.model;
    if (selected) details = await detail(conn, selected.id);
    if (details?.model !== before) facts = undefined;
    footer();
    describeModel();
  }
  async function chooseThinking(current: Detail | Draft) {
    const reasoning = (await modelFacts(conn, current))?.reasoning;
    let keep = false;
    const level = await ui.show<string>(
      (_, finish) =>
        new ThinkingSelectorComponent(
          current.thinking as never,
          (reasoning ? THINKING_LEVELS : ['off']) as never,
          finish,
          () => finish(),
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
  async function addDirectory(current: Detail | Draft, input: string) {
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
  async function removeDirectory(current: Detail | Draft, input: string) {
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
  async function begin(draft: Draft) {
    const row = await createSession(conn, draft, async (name) => {
      const answer = await ui.choose(`Create Roam project “${name}” for ${draft.location?.folder}?`, [
        'Yes, create project and session',
        'No, leave this folder unregistered',
      ]);
      return answer === 0 && !stopped && !offline;
    });
    if (!row) throw Error('No project created · nothing was sent');
    await attach(row);
    if (draft.folders.length && details) await saveFolders(conn, details, draft.folders);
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
          ? `${selected.id} · conversation ${details && !isDraft(details) ? details.conversation : '—'} · ${offline ? 'offline' : chat ? 'watching' : 'not attached'}`
          : details
            ? noSession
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
      if (text === '/new') {
        if (!selected && details) return ui.status(noSession);
        return prepare(await (selected ? draftBeside(conn, selected.id) : draftHere(conn, cwd)));
      }
      if (!details || (selected && !chat)) throw Error('Use /resume or /new to open a session.');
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
      if (/^\/(?:refresh|earlier|compact|dequeue|tree|name .*)$/.test(text) && isDraft(details))
        throw Error(noSession);
      if (text === '/earlier') return await chat?.earlier();
      if (text === '/compact') return await chat?.compact();
      if (text === '/dequeue') {
        const queued = await chat?.dequeue();
        if (queued) ui.restore(queued);
        else ui.status('No queued messages of yours to take back');
        return;
      }
      if (text === '/tree' && chat && !isDraft(details)) {
        const entry = await browse(chat.outline(), keyOf(details), ui.show, ui.rows());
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
      if (isDraft(details)) {
        if (text.startsWith('/') && details.project !== undefined) parts(text, await skills);
        await begin(details);
      }
      if (!chat || !details || isDraft(details))
        throw Error('Connection changed. Check the conversation before sending again.');
      const target = keyOf(details);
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
    quit();
    throw error;
  }
  if (stopped) return conn.close();
  try {
    ui.status('Opening…');
    if (opts.resume || opts.session || opts.continue) {
      const rows = await listSessions(conn);
      const row = opts.session
        ? rows.find((r) => r.id === opts.session)
        : opts.continue
          ? await latest(conn, rows, cwd)
          : undefined;
      if (opts.session && !row) throw Error('Session not found · /resume to choose another');
      if (row) await attach(row);
      else if (rows.length) await resume(rows);
    }
    if (!selected && !stopped) prepare(await draftHere(conn, cwd));
    occupied = false;
    if (keyWarning && !stopped) ui.status(keyWarning);
    else if (!chat && !stopped && (opts.resume || opts.continue))
      ui.status(
        `Type to start a new session · /resume to choose one · ${keyDisplayText('app.exit')} to exit`,
      );
    if (opts.prompt) {
      if (chat || !(opts.resume || opts.continue)) await ui.submit(opts.prompt);
      else ui.draft(opts.prompt);
    }
  } catch (e) {
    if (opts.prompt) ui.draft(opts.prompt);
    report(e);
  } finally {
    occupied = false;
  }
}
