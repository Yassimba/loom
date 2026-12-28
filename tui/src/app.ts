import { randomUUID } from 'node:crypto';
import { realpathSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { SettingsManager, ThinkingSelectorComponent } from '@earendil-works/pi-coding-agent';
import { getCapabilities } from '@earendil-works/pi-tui';
import { THINKING_LEVELS } from '@earendil-works/pi-roam/v1/harness';
import { discover, saved } from './roam/auth.ts';
import { connect, SignInRequired } from './roam/connection.ts';
import { openChat } from './roam/conversation.ts';
import { fileAt, searchFiles, uploadFile } from './roam/files.ts';
import { findFolders, placeFolder, saveFolders, sessionFolders } from './roam/folders.ts';
import { preferences, saveScope } from './roam/preferences.ts';
import { archiveSession, listArchived, renameSession, restoreSession } from './roam/session-actions.ts';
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
  searchSessions,
  setAutoCompact,
  setModel,
  setThinking,
} from './roam/sessions.ts';
import { exportSession } from './export.ts';
import { listSkills, listTemplates, parts, type Skill, type Template } from './roam/skills.ts';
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
  '/hotkeys lists every shortcut  ·  /new  /resume  /tree  /model  /thinking  /scoped-models  /name  /archive  /restore  /add-dir  /compact  /copy  /session  /export  /settings  /quit';
const noSession = 'No session yet · your first message starts one';
const keyOf = (d: Detail) => d.session + ':' + d.conversation;

export async function run(origin: string, opts: Options) {
  const cwd = realpathSync.native(process.cwd());
  const keyWarning = loadKeys();
  let conn!: Awaited<ReturnType<typeof connect>>;
  let selected: Session | undefined, details: Detail | Draft | undefined, chat: Chat | undefined;
  let skills: Promise<Skill[]> = Promise.resolve([]);
  let templates: Promise<Template[]> = Promise.resolve([]);
  let facts: ModelFacts | undefined;
  let scope: string[] | undefined;
  const scopeOf = (entries: ModelEntry[]) => scope ?? preferences().scope ?? piScope(entries);
  let reconnecting = false;
  let generation = 0,
    stopped = false,
    offline = false,
    occupied = true,
    busy = false;
  let pending: { text: string; id: string; target: string } | undefined;
  const settings = SettingsManager.create(cwd);
  const hint = settings.getTuiMode() === 'fullscreen' && settings.getFullscreenExitOutput() === 'resume-hint';
  const ui = shell(
    {
      submit: execute,
      async upload(name, body) {
        if (!details || offline) throw Error('Please wait for the connection.');
        return uploadFile(conn, details, origin, name, body);
      },
      run(action) {
        if (action === 'quit') quit();
        else if (action === 'abort')
          void chat?.abort().then((queued) => queued && ui.restore(queued), report);
        else void execute('/' + action).catch(report);
      },
    },
    undefined,
    settings,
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
      name: selected?.name,
      model: facts?.model ?? details?.model.split('/').slice(1).join('/'),
      provider: facts?.provider,
      providers: facts?.providers,
      reasoning: facts?.reasoning,
      thinking: details?.thinking,
      contextWindow: facts?.contextWindow,
      autoCompact: details?.autoCompact,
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
    chat = selected = details = facts = undefined;
    busy = false;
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
    templates = listTemplates(conn, d).catch((e) => {
      if (epoch === generation) report('Prompt templates unavailable: ' + reason(e));
      return [];
    });
    describeModel();
    const folder = localFolder(conn, d).catch(() => undefined);
    let offered: Promise<ModelEntry[]> | undefined;
    void Promise.all([skills, templates, folder]).then(([skills, templates, directory]) => {
      if (epoch !== generation) return;
      ui.target(key, {
        skills,
        templates,
        directory,
        find: (query) => searchFiles(conn, d, query),
        models: () => (offered ??= models(conn, d).catch(() => [])),
      });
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
  /** Roam names a session after its first message. */
  async function learnName() {
    const unnamed = selected;
    if (!unnamed || unnamed.name) return;
    const found = (await listSessions(conn).catch(() => [])).find((s) => s.id === unnamed.id);
    if (!found?.name || selected !== unnamed) return;
    selected = found;
    footer();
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
        if (busy && !view.busy) void learnName();
        busy = view.busy;
      },
      (e) => {
        if (epoch === generation) {
          lost();
          ui.status('Live updates interrupted · reconnecting · ' + reason(e));
        }
      },
      () => settings.getShowImages() && !!getCapabilities().images,
    );
    if (epoch !== generation) {
      session.close();
      return;
    }
    chat = session;
    ui.recall(session.said());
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
        search: (query) => searchSessions(conn, query),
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
  /** Archives the session on screen and leaves a fresh one, not made yet, in its place. */
  async function archive(row: Session) {
    if (busy) {
      const answer = await ui.choose(
        'The agent is still working. Archiving pauses it until you restore the session.',
        ['Archive anyway', 'Cancel'],
      );
      if (answer !== 0 || selected !== row || offline || stopped) return;
    }
    const next = await draftBeside(conn, row.id).catch(() => draftHere(conn, cwd));
    // Leave first: an archived session ends its live updates, which would look like a lost connection.
    prepare(next);
    try {
      await archiveSession(conn, row.id);
    } catch (e) {
      if (!offline && !stopped) await attach(row);
      throw e;
    }
    ui.status(`Archived ${row.name ? `“${row.name}”` : 'the session'} · /restore brings it back`);
  }
  /** Brings a session back from Roam's Archive and opens it. */
  async function restore() {
    const archived = await listArchived(conn);
    if (!archived.length) return ui.status('No archived sessions');
    const project = selected?.project ?? (details && isDraft(details) ? details.project : undefined);
    const here = (session: Session) => project === undefined || session.project === project;
    const only = async () => {
      throw Error('Restore the session first: Enter');
    };
    ui.status('Archived sessions · Enter restores one and opens it');
    const picked = await pickSession(
      {
        list: async () => archived.map((session) => ({ session, here: here(session) })),
        search: async () => [],
        rename: only,
        archive: only,
      },
      ui.show,
      undefined,
      ui.status,
    );
    if (picked === 'exit') return quit();
    if (stopped || offline) return;
    ui.status('');
    const row = picked && archived.find(({ id }) => id === picked.open.id);
    if (!row) return;
    await restoreSession(conn, row);
    await attach(row);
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
    if (!draft.autoCompact && details) await setAutoCompact(conn, details, false);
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
    if (text === '/copy') return ui.status(await ui.copyReply());
    if (text === '/settings') {
      const current = details;
      await ui.settings({
        on: current?.autoCompact ?? true,
        change(on) {
          if (!current) return ui.status('Auto-compact belongs to a session · /resume or /new');
          void setAutoCompact(conn, current, on).then(footer, report);
        },
      });
      chat?.redraw();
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
      if (text === '/restore') return await restore();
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
      const level = text.match(/^\/thinking\s+(\S+)$/)?.[1];
      if (level) {
        await setThinking(conn, details, level);
        return await refresh();
      }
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
      if (
        /^\/(?:refresh|earlier|compact(?:\s.*)?|dequeue|tree|session|archive|export(?:\s.*)?|name(?:\s.*)?)$/s.test(
          text,
        ) &&
        isDraft(details)
      )
        throw Error(noSession);
      if (text === '/earlier') return await chat?.earlier();
      const compact = text.match(/^\/compact(?:\s+(.*))?$/s);
      if (compact) {
        // A summary takes a while, and messages may queue meanwhile.
        void chat?.compact(compact[1]).catch(report);
        return;
      }
      if (text === '/dequeue') {
        const queued = await chat?.dequeue();
        if (queued) ui.restore(queued);
        else ui.status('No queued messages of yours to take back');
        return;
      }
      if (text === '/tree' && chat && !isDraft(details)) {
        const entry = await browse(
          chat.outline(),
          keyOf(details),
          ui.show,
          ui.rows(),
          settings.getTreeFilterMode(),
        );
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
      if (text === '/archive' && selected) return await archive(selected);
      if (text === '/session' && chat && selected && !isDraft(details)) {
        const said = (await chat.whole()).flatMap((entry) =>
          entry.type === 'message' ? [entry.message] : [],
        );
        const count = (role: string) => said.filter((message) => message.role === role).length;
        const { input, cacheRead, cacheWrite, output, cost } = chat.usage();
        const rows = {
          Name: selected.name || 'None yet',
          ID: selected.id,
          Project: selected.project || 'Global',
          Folder: details.location?.folder ?? 'None',
          Model: `${facts?.model ?? 'None'} · ${details.thinking}`,
          Messages: `${count('user')} to the agent, ${count('assistant')} replies, ${count('toolResult')} tool results`,
          Input: `${(input + cacheRead + cacheWrite).toLocaleString('en')} tokens, ${cacheRead.toLocaleString('en')} from the cache`,
          Output: `${output.toLocaleString('en')} tokens`,
          Cost: `$${cost.total.toFixed(3)}`,
        };
        const list = Object.entries(rows).map(
          ([name, value]) => `- **${name}:** \`${value.replaceAll('`', "'")}\``,
        );
        return ui.tell('Session', list.join('\n'));
      }
      if (/^\/export(?:\s|$)/.test(text) && chat && selected && !isDraft(details)) {
        const to = text
          .slice(7)
          .trim()
          .replace(/^@/, '')
          .replace(/^(["'])(.*)\1$/, '$2');
        ui.status('Exporting…');
        const { id, name } = selected;
        const folder = details.location?.folder ?? cwd;
        return ui.status(
          'Exported to ' + (await exportSession(await chat.whole(), { id, name, folder }, to)),
        );
      }
      if (/^\/name(?:\s|$)/.test(text) && selected) {
        const name = text.slice(6).trim();
        if (!name)
          return ui.status(selected.name ? `Session name: ${selected.name}` : 'Usage: /name <new name>');
        await renameSession(conn, selected.id, name);
        selected = { ...selected, name };
        return footer();
      }
      const [, command, argument = ''] = text.match(/^\/(add-dir|rm-dir)(?:\s+(.*))?$/) ?? [];
      const folder = argument.replace(/^@/, '').replace(/^(["'])(.*)\1$/, '$2');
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
      const template = text.match(/^\/(?!skill:)(\S*)/)?.[1];
      if (template !== undefined && !(await templates).some((t) => t.name === template))
        throw Error('Unknown command · /help');
      if (isDraft(details)) {
        if (text.startsWith('/') && details.project !== undefined)
          await parts(text, { skills: await skills });
        await begin(details);
      }
      if (!chat || !details || isDraft(details))
        throw Error('Connection changed. Check the conversation before sending again.');
      const target = keyOf(details);
      if (!pending || pending.target !== target || pending.text !== text)
        pending = { target, text, id: randomUUID() };
      const active = chat,
        current = details;
      const available = text.includes('@') || text.startsWith('/skill:') ? await skills : [];
      if (chat !== active || offline || stopped)
        throw Error('Connection changed. Check the conversation before sending again.');
      // Roam fills in a template only when its name comes first, so command output waits for another message.
      const commandOutput = template === undefined ? ui.commandOutput() : undefined;
      await active.submit(
        text,
        pending.id,
        { skills: available, file: (path) => fileAt(conn, current, path) },
        mode,
        commandOutput?.text,
      );
      commandOutput?.clear();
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
