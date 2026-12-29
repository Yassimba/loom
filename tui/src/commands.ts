import { lastName } from '@earendil-works/pi-roam/v1';
import { type Current, keyOf, type Visit } from './current.ts';
import { exportSession } from './export.ts';
import { budget, setBudget } from './roam/autocompact.ts';
import { parseBudget } from './roam/autocompact-kind.ts';
import { findFolders, type FolderScope, folderScopes, placeFolder } from './roam/folders.ts';
import type { Extensions } from './extensions.ts';
import type { Chat } from './roam/conversation.ts';
import {
  cycleModel,
  cycleThinking,
  modelFacts,
  models,
  runsAt,
  saveThinking,
  setModel,
  setThinking,
} from './roam/models.ts';
import { preferences, saveScope } from './roam/preferences.ts';
import { archiveSession, listArchived, renameSession, restoreSession } from './roam/session-actions.ts';
import {
  draftBeside,
  draftHere,
  inScratch,
  latest,
  listSessions,
  moveToProject,
  projectFor,
  searchSessions,
  setAutoCompact,
} from './roam/sessions.ts';
import { isDraft } from './roam/things.ts';
import type { Listed } from './tui/completion.ts';
import { hotkeys, loadKeys } from './tui/keys.ts';
import { chooseModel, piScope, scopeModels } from './tui/panels/models.ts';
import { type SettingsManager, ThinkingSelectorComponent } from './tui/pi.ts';
import { pickSession, type Sessions } from './tui/panels/session-picker.ts';
import type { Shell } from './tui/shell.ts';
import { browse } from './tui/panels/tree.ts';
import type { Detail, Draft, ModelEntry, Session } from './types.ts';

/** What a command works with. */
export type App = {
  current: Current;
  ui: Shell;
  settings: SettingsManager;
  /** Loom's own, which win over an extension's of the same name. */
  commands: readonly Command[];
  extensions: Extensions;
  /** The folder Loom was started in. */
  cwd: string;
  quit(): void;
  /** The models Ctrl+P cycles through in this run, once chosen in it. */
  scope?: string[];
};

/** A session or draft whose settings are known. */
type Place = Visit & { details: Detail | Draft };
type Open = Visit & { session: Session; details: Detail; chat: Chat };
type Work<Args extends unknown[]> = (app: App, argument: string, ...visit: Args) => void | Promise<void>;
/** One slash command. `needs` is what must be there before it runs; without it the command runs at any time. */
export type Command = Listed &
  (
    | { needs?: undefined; run: Work<[]> }
    | { needs: 'roam'; run: Work<[]> }
    | { needs: 'place'; run: Work<[Place]> }
    | { needs: 'session'; run: Work<[Open]> }
  );

const NO_SESSION = 'No session yet · your first message starts one';
/** A path as typed after a command: without the `@` of a mention or the quotes around it. */
const typedPath = (text: string) => text.replace(/^@/, '').replace(/^(["'])(.*)\1$/, '$2');

/** Every command, in the order `/` offers them. One without a `description` is for a key and is not offered. */
export const commands: readonly Command[] = [
  { name: 'new', description: 'Start a fresh session in the same place', needs: 'roam', run: startNew },
  {
    name: 'resume',
    description: 'Pick another session',
    needs: 'roam',
    run: async (app) => void (await resume(app)),
  },
  {
    name: 'project',
    description: 'Make this folder a project and move this session into it',
    argument: '[name]',
    needs: 'place',
    run: intoProject,
  },
  { name: 'tree', description: 'Browse this conversation', needs: 'session', run: tree },
  {
    name: 'model',
    description: 'Choose the model',
    argument: '[provider/model]',
    completes: 'model',
    needs: 'place',
    run: model,
  },
  {
    name: 'thinking',
    description: 'Choose the thinking level',
    argument: '[level]',
    completes: 'thinking',
    needs: 'place',
    run: thinking,
  },
  {
    name: 'scoped-models',
    description: 'Choose the models Ctrl+P cycles through',
    needs: 'place',
    run: scopedModels,
  },
  {
    name: 'name',
    description: 'Rename this session',
    argument: '[new name]',
    needs: 'session',
    run: rename,
  },
  {
    name: 'archive',
    description: 'Archive this session and start a fresh one',
    needs: 'session',
    run: archive,
  },
  { name: 'restore', description: 'Bring back an archived session', needs: 'roam', run: restore },
  { name: 'agents', description: 'Open one of this session’s subagents', needs: 'session', run: subagents },
  {
    name: 'add-dir',
    description: 'Include another folder in this session or its whole project',
    argument: '[folder]',
    completes: 'folder',
    needs: 'place',
    run: addFolder,
  },
  {
    name: 'dirs',
    description: 'List the folders added to this session and its project',
    needs: 'place',
    async run({ current, ui }, _, { details }) {
      const scopes = await folderScopes(current.client, details);
      const lists = scopes.flatMap((scope) =>
        scope?.paths.length ? `${scope.label}: ${scope.paths.join(', ')}` : [],
      );
      ui.status(lists.join(' · ') || 'No folders added · /add-dir');
    },
  },
  {
    name: 'rm-dir',
    description: 'Forget an added folder without deleting files',
    argument: '[folder]',
    needs: 'place',
    run: removeFolder,
  },
  {
    name: 'compact',
    description: 'Summarise earlier context',
    argument: '[what to keep]',
    needs: 'session',
    run({ current }, instructions, { chat }) {
      // A summary takes a while, and messages may queue meanwhile.
      void chat.compact(instructions).catch((error) => current.report(error));
    },
  },
  {
    name: 'autocompact',
    description: 'Set at how many tokens every session compacts',
    argument: '[400k or default]',
    needs: 'roam',
    run: autocompact,
  },
  {
    name: 'copy',
    description: 'Copy the last reply',
    async run({ ui }) {
      ui.status(await ui.copyReply());
    },
  },
  {
    name: 'session',
    description: 'Show what this session is and has used',
    needs: 'session',
    run: describe,
  },
  {
    name: 'export',
    description: 'Save this conversation as HTML, or .jsonl',
    argument: '[path]',
    needs: 'session',
    async run({ ui, cwd }, argument, { session: { id, name }, details, chat }) {
      ui.status('Exporting…');
      const folder = details.location?.folder ?? cwd;
      const path = await exportSession(await chat.whole(), { id, name, folder }, typedPath(argument));
      ui.status('Exported to ' + path);
    },
  },
  { name: 'settings', description: 'Change your Pi settings and auto-compact', run: settings },
  {
    name: 'earlier',
    description: 'Load older messages',
    needs: 'session',
    run: (_app, _argument, { chat }) => chat.earlier(),
  },
  {
    name: 'hotkeys',
    description: 'List every shortcut',
    run: ({ ui, extensions }) => ui.tell('Keyboard Shortcuts', hotkeys(extensions.shortcuts)),
  },
  {
    name: 'reload',
    description: 'Load extensions and keybindings.json again',
    async run({ ui, extensions }) {
      const warning = loadKeys();
      // Before the session starts again for the extensions, which may have something to say.
      await extensions.load(() =>
        ui.status(warning || `Reloaded ${extensions.loaded ? 'extensions and ' : ''}keybindings.json`),
      );
    },
  },
  { name: 'status', description: 'Show the session and connection', run: status },
  {
    name: 'refresh',
    description: 'Reattach to this session',
    needs: 'roam',
    async run({ current }) {
      const { session, subagent } = current.visit ?? {};
      if (!session) throw Error(NO_SESSION);
      await current.open(session, subagent);
    },
  },
  {
    name: 'help',
    description: 'List commands',
    run: ({ ui, extensions }) => ui.tell('Commands', help(extensions.commands)),
  },
  { name: 'quit', description: 'Leave without stopping the agent', run: ({ quit }) => quit() },
  { name: 'exit', description: 'Same as /quit', run: ({ quit }) => quit() },
  { name: 'next-model', needs: 'place', run: (app, _, visit) => stepModel(app, visit, 1) },
  { name: 'previous-model', needs: 'place', run: (app, _, visit) => stepModel(app, visit, -1) },
  {
    name: 'cycle-thinking',
    needs: 'place',
    async run({ current }, _, visit) {
      await cycleThinking(current.client, visit.details);
      await current.refresh(visit);
    },
  },
  {
    name: 'dequeue',
    needs: 'session',
    async run({ ui }, _, { chat, details }) {
      const queued = await chat.dequeue();
      if (queued) ui.restore(queued, keyOf(details));
      else ui.status('No queued messages of yours to take back');
    },
  },
];
const byName = new Map(commands.map((command) => [command.name, command]));

/** Runs a slash command, or sends anything else to the agent. */
export async function execute(app: App, text: string, mode?: 'steer' | 'followUp') {
  if (text.startsWith('/')) text = text.trimEnd();
  const [, name, argument = ''] = text.match(/^\/(\S*)\s*(.*)$/s) ?? [];
  const command = name === undefined ? undefined : byName.get(name);
  if (command && argument && !command.argument) throw Error(`/${name} takes nothing after it`);
  if (command && !command.needs) return command.run(app, argument);
  if (!command && name && (await app.extensions.run(name, argument))) return;
  const { current } = app;
  await current.alone(async () => {
    if (command?.needs === 'roam') return command.run(app, argument);
    const { visit } = current;
    if (!visit?.details || (visit.session && !visit.chat))
      throw Error('Use /resume or /new to open a session.');
    if (command?.needs === 'place') return command.run(app, argument, visit as Place);
    if (command?.needs === 'session') {
      if (!visit.session) throw Error(NO_SESSION);
      return command.run(app, argument, visit as Open);
    }
    if (name !== undefined && !name.startsWith('skill:')) {
      const templates = await visit.templates;
      if (!templates.some((template) => template.name === name)) throw Error('Unknown command · /help');
    }
    await current.send(text, mode);
  });
}

function help(added: readonly Listed[]) {
  const rows = [...commands, ...added].flatMap(({ name, argument, description }) =>
    description ? [`| \`/${[name, argument].filter(Boolean).join(' ')}\` | ${description} |`] : [],
  );
  return ['| Command | What it does |', '|---|---|', ...rows].join('\n');
}

/** A draft in the project and folder of a session, or in this folder when that session is out of reach. */
const draftNear = ({ current, cwd }: App, { id }: Session) =>
  draftBeside(current.client, id).catch(() => draftHere(current.client, cwd));

async function startNew(app: App) {
  const { current, ui, cwd } = app;
  const { visit } = current;
  if (visit && !visit.session) return ui.status(NO_SESSION);
  await current.prepare(
    await (visit?.session ? draftNear(app, visit.session) : draftHere(current.client, cwd)),
  );
}

/** Moves the session or draft on screen from Global into its folder's project, which is made when there is none. */
async function intoProject({ current, ui }: App, typed: string, visit: Place) {
  const { client } = current;
  const { session, details, subagent } = visit;
  const project = projectOnScreen(current);
  if (project) return ui.status(`Already in project ${project}`);
  if (isDraft(details) && details.scratch) throw Error(NO_SESSION);
  const { location } = details;
  if (!location) throw Error('This session has no working folder.');
  // Roam names a scratch folder by an id.
  if (!typed && !isDraft(details) && (await inScratch(client, details)))
    throw Error('Name the project: /project <name>');
  const { workspace, name } = await projectFor(
    client,
    location,
    typed || lastName(location.folder) || 'Root',
  );
  if (isDraft(details)) await current.prepare({ ...details, place: workspace, project: name });
  else if (session) {
    await moveToProject(client, session.id, workspace);
    await current.open({ ...session, project: name }, subagent);
  }
  ui.status(`In project ${name}`);
}

/** Shows the session picker over `sessions`, those of the project on screen first. */
async function pick(
  app: App,
  sessions: Omit<Sessions, 'list'> & { list(): Promise<Session[]> },
  project?: string,
) {
  const { current, ui, quit } = app;
  const picked = await pickSession(
    {
      ...sessions,
      list: async () => {
        const rows = await sessions.list();
        // Outside a project with nothing in Global yet, every session is as near.
        const everywhere = !project && rows.every((session) => session.project);
        return rows.map((session) => ({
          session,
          here: project === undefined || everywhere || session.project === project,
        }));
      },
    },
    ui.show,
    current.visit?.session?.id,
    ui.status,
  );
  if (picked === 'exit') quit();
  else return picked?.open;
}

function projectOnScreen({ visit }: Current) {
  if (visit?.session) return visit.session.project;
  return visit?.details && isDraft(visit.details) ? visit.details.project : undefined;
}

/** Picks a session and opens it. Answers whether one was picked. */
export async function resume(app: App): Promise<boolean> {
  const { current, ui, cwd } = app;
  const rows = await listSessions(current.client);
  if (!rows.length) throw Error('No sessions yet · your first message starts one');
  ui.status('');
  const session = await pick(
    app,
    {
      list: () => listSessions(current.client),
      search: async (query) => searchSessions(current.client, query),
      async rename(id, name) {
        await renameSession(current.client, id, name);
        current.renamed(id, name);
      },
      archive: async (id) => archiveSession(current.client, id),
    },
    projectOnScreen(current) ?? (await latest(current.client, rows, cwd))?.project,
  );
  if (session) await current.open(session);
  return session !== undefined;
}

/** Archives the session on screen and leaves a fresh one, not made yet, in its place. */
async function archive(app: App, _: string, visit: Open) {
  const { current, ui } = app;
  if (visit.busy) {
    const answer = await ui.choose(
      'The agent is still working. Archiving pauses it until you restore the session.',
      ['Archive anyway', 'Cancel'],
    );
    if (answer !== 0) return;
  }
  const { session } = visit;
  const next = await draftNear(app, session);
  // Leave first: an archived session ends its live updates, which would look like a lost connection.
  await current.prepare(next);
  try {
    await archiveSession(current.client, session.id);
  } catch (error) {
    if (!current.offline) await current.open(session);
    throw error;
  }
  ui.status(`Archived ${session.name ? `“${session.name}”` : 'the session'} · /restore brings it back`);
}

/** Brings a session back from Roam's Archive and opens it. */
async function restore(app: App) {
  const { current, ui } = app;
  const archived = await listArchived(current.client);
  if (!archived.length) return ui.status('No archived sessions');
  const restoreFirst = async () => {
    throw Error('Restore the session first: Enter');
  };
  ui.status('Archived sessions · Enter restores one and opens it');
  const picked = await pick(
    app,
    {
      list: async () => archived,
      search: async () => [],
      rename: restoreFirst,
      archive: restoreFirst,
    },
    projectOnScreen(current),
  );
  ui.status('');
  const row = archived.find(({ id }) => id === picked?.id);
  if (!row) return;
  await restoreSession(current.client, row);
  await current.open(row);
}

async function rename({ current, ui }: App, name: string, { session }: Open) {
  if (!name) return ui.status(session.name ? `Session name: ${session.name}` : 'Usage: /name <new name>');
  await renameSession(current.client, session.id, name);
  current.renamed(session.id, name);
}

const scopeOf = (app: App, entries: ModelEntry[]) => app.scope ?? preferences().scope ?? piScope(entries);

async function model(app: App, search: string, visit: Place) {
  const { current, ui } = app;
  const entries = await models(current.client, visit.details);
  const key = await chooseModel(entries, visit.details.model, scopeOf(app, entries), search, ui.show);
  if (!key) return;
  await setModel(current.client, visit.details, key);
  await current.refresh(visit);
}

async function stepModel(app: App, visit: Place, step: 1 | -1) {
  const { current } = app;
  const entries = await models(current.client, visit.details);
  await cycleModel(current.client, visit.details, entries, step, scopeOf(app, entries));
  await current.refresh(visit);
}

async function scopedModels(app: App, _: string, { details }: Place) {
  const { current, ui } = app;
  const entries = await models(current.client, details);
  await scopeModels(
    entries,
    scopeOf(app, entries),
    ui.show,
    (scope) => (app.scope = scope),
    (scope) => {
      saveScope(scope);
      ui.status('Saved for later sessions');
    },
  );
}

async function thinking({ current, ui }: App, level: string, visit: Place) {
  let keep = false;
  if (!level) {
    const levels = (await modelFacts(current.client, visit.details))?.thinkingLevels ?? ['off'];
    const picked = await ui.show<string>(
      (_, finish) =>
        new ThinkingSelectorComponent(
          runsAt(visit.details.thinking, levels),
          [...levels],
          finish,
          () => finish(),
          (chosen) => {
            keep = true;
            finish(chosen);
          },
        ),
    );
    if (!picked) return;
    level = picked;
  }
  await setThinking(current.client, visit.details, level);
  await current.refresh(visit);
  if (keep) saveThinking(visit.details);
}

async function addFolder({ current, ui }: App, argument: string, { details }: Place) {
  const input = typedPath(argument);
  if (!input) {
    ui.restore('/add-dir ');
    return ui.status('Type a path or a project’s name · Tab opens a folder, Enter picks it');
  }
  let { path, matches = [] } = await findFolders(current.client, details, input);
  if (!path) {
    if (!matches.length) throw Error(`No folder found for “${input}”`);
    const picked = await ui.choose('Add folder', matches);
    if (picked === undefined) return;
    path = await placeFolder(current.client, details, matches[picked]);
  }
  const known = `Already in context: ${path}`;
  let [own, project] = await folderScopes(current.client, details);
  if (path === details.location?.folder || project?.paths.includes(path)) return ui.status(known);
  let forProject = false;
  if (project?.save) {
    const mine = own.paths.includes(path) ? `${own.label} (already added)` : own.label;
    const picked = await ui.choose(`Add ${path} for`, [mine, project.label]);
    if (picked === undefined) return;
    forProject = picked === 1;
    // They may have changed while the question was open.
    [own, project] = await folderScopes(current.client, details);
  }
  const to = forProject ? project : own;
  if (!to?.save) throw Error('You can no longer add folders to this project.');
  if (to.paths.includes(path)) return ui.status(known);
  await to.save([...to.paths, path]);
  // The project's folders reach this session too.
  if (forProject && own.paths.includes(path)) await own.save?.(without(own.paths, path));
  ui.status(`Added ${path} · ${to.label}`);
}

const without = (paths: string[], path: string) => paths.filter((each) => each !== path);

async function removeFolder({ current, ui }: App, argument: string, { details }: Place) {
  const input = typedPath(argument);
  const added = (await folderScopes(current.client, details)).flatMap((scope, index) =>
    scope?.save ? scope.paths.map((path) => ({ path, index, label: scope.label })) : [],
  );
  if (!added.length) return ui.status('No folders to remove · /add-dir');
  let picked: (typeof added)[number] | undefined;
  if (input) {
    const wanted = input.replace(/(.)[\\/]+$/, '$1');
    const named = added.filter(({ path }) => lastName(path) === wanted);
    picked =
      added.find(({ path }) => path === wanted) ??
      (new Set(named.map(({ path }) => path)).size === 1 ? named[0] : undefined);
    if (!picked) throw Error('No single match. Use the full path from /dirs');
  } else {
    const chosen = await ui.choose(
      'Remove from context',
      added.map(({ path, label }) => `${path} · ${label}`),
    );
    if (chosen === undefined) return;
    picked = added[chosen]!;
  }
  const { path, index, label } = picked;
  const now: FolderScope | undefined = (await folderScopes(current.client, details))[index];
  await now?.save?.(without(now.paths, path));
  ui.status(`Removed ${path} · ${label}`);
}

async function tree({ ui, settings }: App, _: string, { chat, details }: Open) {
  const filter = settings.getTreeFilterMode();
  const entry = await browse(chat.outline(), keyOf(details)!, ui.show, ui.rows(), filter);
  if (!entry) return;
  if (entry.type === 'message' && entry.message.role === 'user' && typeof entry.message.content === 'string')
    ui.restore(entry.message.content);
  else ui.status('Roam keeps one line of conversation: pick one of your messages to reuse it');
}

/** Opens a subagent, also one that has ended and left the list under the editor. */
async function subagents({ current, ui }: App, _: string, { session }: Open) {
  const all = current.subagents;
  if (!all.length) return ui.status('This session has no subagents');
  const rows = all.map(({ name, state, task }) =>
    [name, state, task.split('\n')[0]].filter(Boolean).join(' · '),
  );
  const picked = await ui.choose('Subagents', ['main', ...rows]);
  if (picked !== undefined) await current.open(session, all[picked - 1]?.conversation);
}

async function describe({ current, ui }: App, _: string, { session, details, chat, facts }: Open) {
  const said = (await chat.whole()).flatMap((entry) => (entry.type === 'message' ? [entry.message] : []));
  const count = (role: string) => said.filter((message) => message.role === role).length;
  const { input, cacheRead, cacheWrite, output } = chat.usage();
  const { total, agents } = current.spend ?? { total: 0, agents: [] };
  const dollars = (cost: number) => `$${cost.toFixed(3)}`;
  const each = agents.map(({ name, cost }) => `${name} ${dollars(cost)}`).join(', ');
  const rows = {
    Name: session.name || 'None yet',
    ID: session.id,
    Project: session.project || 'Global',
    Folder: details.location?.folder ?? 'None',
    Model: `${facts?.model ?? 'None'} · ${facts ? runsAt(details.thinking, facts.thinkingLevels) : details.thinking}`,
    Messages: `${count('user')} to the agent, ${count('assistant')} replies, ${count('toolResult')} tool results`,
    Input: `${(input + cacheRead + cacheWrite).toLocaleString('en')} tokens, ${cacheRead.toLocaleString('en')} from the cache`,
    Output: `${output.toLocaleString('en')} tokens`,
    Cost: agents.length > 1 ? `${dollars(total)}: ${each}` : dollars(total),
  };
  const list = Object.entries(rows).map(
    ([name, value]) => `- **${name}:** \`${value.replaceAll('`', "'")}\``,
  );
  ui.tell('Session', list.join('\n'));
}

async function autocompact({ current, ui }: App, typed: string) {
  const reset = typed === 'default';
  const tokens = reset ? null : parseBudget(typed);
  if (typed && tokens === undefined) throw Error('Type a number from 100k to 10m, such as 400k, or default');
  if (tokens !== undefined) await setBudget(current.client, tokens);
  const now = tokens === undefined ? await budget(current.client) : tokens;
  ui.status(
    now === null
      ? 'Sessions compact when the context is almost full · /autocompact 400k'
      : `Every session compacts at ${now.toLocaleString('en')} tokens · /autocompact default`,
  );
}

async function settings({ current, ui }: App) {
  const { visit } = current;
  await ui.settings({
    on: visit?.details?.autoCompact ?? true,
    change(on) {
      if (!visit?.details) return ui.status('Auto-compact belongs to a session · /resume or /new');
      const change = async (details: Detail | Draft) => {
        await setAutoCompact(current.client, details, on);
        await current.refresh(visit);
      };
      change(visit.details).catch((error) => current.report(error));
    },
  });
  visit?.chat?.redraw();
}

function status({ current, ui }: App) {
  const { visit, offline } = current;
  if (!visit?.session) return ui.status(visit ? NO_SESSION : 'No active session · /resume');
  const { session, details, chat } = visit;
  const conversation = details && !isDraft(details) ? details.conversation : '—';
  const link = offline ? 'offline' : chat ? 'watching' : 'not attached';
  ui.status(`${session.id} · conversation ${conversation} · ${link}`);
}
