import type { ConversationKey } from '@earendil-works/pi-roam/v1/harness';
import { lastName } from '@earendil-works/pi-roam/v1';
import { type Component, Text, truncateToWidth } from '@earendil-works/pi-tui';
import { banner } from '../../extensions/loom-banner/src/banner.ts';
import { completeDirectories } from '../../extensions/pi-add-dir/src/paths.ts';
import { agentParts } from './extensions.ts';
import { herdr } from './herdr.ts';
import type { Link } from './link.ts';
import { choosePlace, useFromNowOn } from './login.ts';
import { pickSession } from './panels/session-picker.ts';
import { report, Subagents } from './panels/subagents.ts';
import type { ExtensionAPI, ExtensionCommandContext } from './pi.ts';
import { budget, setBudget } from './roam/autocompact.ts';
import { parseBudget } from './roam/autocompact-kind.ts';
import { type FolderScope, findFolders, placeFolder, projectFolders } from './roam/folders.ts';
import { addressOf, placeOf } from './roam/place.ts';
import type { Chosen } from './roam/radius.ts';
import { signOutOfRadius } from './roam/radius-account.ts';
import { archiveSession, listArchived, renameSession, restoreSession } from './roam/session-actions.ts';
import {
  inScratch,
  latest,
  listSessions,
  moveToProject,
  projectFor,
  searchSessions,
} from './roam/sessions.ts';
import { followSubagents, followWork } from './roam/subagents.ts';
import { isDraft } from './roam/things.ts';
import type { Sessions } from './runtime.ts';
import type { Screen } from './screen.ts';
import type { RoamSession } from './session.ts';
import { line, reason } from './text.ts';
import type { Session, Subagent } from './types.ts';

export type Loom = { link: Link; sessions: Sessions; screen(): Screen; cwd: string };

const typedPath = (text: string) => text.replace(/^@/, '').replace(/^(["'])(.*)\1$/, '$2');
const without = (paths: string[], path: string) => paths.filter((each) => each !== path);

export function loom({ link, sessions, screen, cwd }: Loom) {
  const pane = herdr();

  function opened() {
    const { session } = sessions.current;
    if (!session) throw Error('No session yet. Send a message to start one.');
    return session;
  }

  async function pick(
    list: () => Promise<Session[]>,
    actions: Omit<Parameters<typeof pickSession>[0], 'list'>,
    project: string | undefined,
  ) {
    const rows = async () => {
      const all = await list();
      const everywhere = !project && all.every((session) => session.project);
      return all.map((session) => ({
        session,
        here: project === undefined || everywhere || session.project === project,
      }));
    };
    const { show } = screen();
    const say = (text: string) => screen().showStatus(text);
    const picked = await pickSession({ ...actions, list: rows }, show, sessions.current.id, say);
    if (picked === 'exit') return void screen().shutdown();
    return picked?.open;
  }

  async function resume() {
    const { client } = link;
    const all = await listSessions(client);
    if (!all.length) throw Error('No sessions yet. Send a message to start one.');
    const { session, project } = sessions.current;
    const inFolder = async () => (link.elsewhere ? undefined : (await latest(client, all, cwd))?.project);
    const near = session || project ? project : await inFolder();
    const chosen = await pick(
      () => listSessions(client),
      {
        search: (query) => searchSessions(client, query),
        async rename(id, name) {
          await renameSession(client, id, name);
          if (id === sessions.current.id) sessions.current.settings.named(name);
        },
        archive: (id) => archiveSession(client, id),
      },
      near,
    );
    if (chosen) await sessions.open(chosen);
  }

  async function archive(ctx: ExtensionCommandContext) {
    const session = opened();
    const working = 'The agent is still working. Archiving pauses it until you restore the session.';
    if (!ctx.isIdle() && (await ctx.ui.select(working, ['Archive anyway', 'Cancel'])) !== 'Archive anyway')
      return;
    const { name } = sessions.current;
    await sessions.open(await sessions.draft(), undefined, 'new');
    try {
      await archiveSession(link.client, session.id);
    } catch (error) {
      if (link.online) await sessions.open(session);
      throw error;
    }
    screen().showStatus(`Archived ${name ? `“${name}”` : 'the session'} · /restore brings it back`);
  }

  async function restore() {
    const { client } = link;
    const archived = await listArchived(client);
    if (!archived.length) return screen().showStatus('No archived sessions');
    const first = async () => {
      throw Error('Restore the session first. Press Enter.');
    };
    screen().showStatus('Archived sessions · Enter restores one and opens it');
    const actions = { search: async () => [], rename: first, archive: first };
    const chosen = await pick(async () => archived, actions, sessions.current.project);
    const row = archived.find(({ id }) => id === chosen?.id);
    if (!row) return;
    await restoreSession(client, row);
    await sessions.open(row);
  }

  async function intoProject(typed: string, ctx: ExtensionCommandContext) {
    const { client } = link;
    const { details, session, subagent, project } = sessions.current;
    if (project) return ctx.ui.notify(`Already in project ${project}`);
    if (isDraft(details) && details.scratch !== undefined) opened();
    const { location } = details;
    if (!location) throw Error('This session has no working folder.');
    // The name of a scratch folder is an id, so ask for a project name.
    if (!typed && !isDraft(details) && (await inScratch(client, details)))
      throw Error('Name the project: /project <name>');
    const { workspace, name } = await projectFor(
      client,
      location,
      typed || lastName(location.folder) || 'Root',
    );
    if (isDraft(details))
      await sessions.open({ ...details, place: workspace, project: name }, undefined, 'new');
    else if (session) {
      await moveToProject(client, session.id, workspace);
      await sessions.open({ ...session, project: name }, subagent);
    }
    screen().showStatus(`In project ${name}`);
  }

  async function folderScopes({ settings }: RoamSession): Promise<[FolderScope, FolderScope?]> {
    const own: FolderScope = {
      label: 'This session',
      paths: await settings.folders(),
      save: (folders) => settings.choose({ folders }),
    };
    return [own, await projectFolders(link.client, settings.details)];
  }

  async function addFolder(argument: string, { ui }: ExtensionCommandContext) {
    const { client } = link;
    const { current } = sessions;
    const { details } = current;
    const input = typedPath(argument);
    if (!input) {
      ui.setEditorText('/add-dir ');
      return ui.notify('Type a path or a project’s name · Tab opens a folder, Enter picks it');
    }
    let { path, matches = [] } = await findFolders(client, details, input).catch((error) => {
      throw /ENOENT/.test(reason(error)) ? Error(`There is no folder ${input}`) : error;
    });
    if (!path) {
      if (!matches.length) throw Error(`No folder found for “${input}”`);
      const picked = await ui.select('Add folder', matches);
      if (!picked) return;
      path = await placeFolder(client, details, picked);
    }
    const known = `Already in context: ${path}`;
    let [own, project] = await folderScopes(current);
    if (path === details.location?.folder || project?.paths.includes(path)) return ui.notify(known);
    let forProject = false;
    if (project?.save) {
      const mine = own.paths.includes(path) ? `${own.label} (already added)` : own.label;
      const picked = await ui.select(`Add ${path} for`, [mine, project.label]);
      if (!picked) return;
      forProject = picked === project.label;
      [own, project] = await folderScopes(current);
    }
    const to = forProject ? project : own;
    if (!to?.save) throw Error('You can no longer add folders to this project.');
    if (to.paths.includes(path)) return ui.notify(known);
    if ((await to.save([...to.paths, path])) === false) return;
    if (forProject && own.paths.includes(path)) await own.save?.(without(own.paths, path));
    ui.notify(`Added ${path} · ${to.label}`);
  }

  async function removeFolder(argument: string, { ui }: ExtensionCommandContext) {
    const { current } = sessions;
    const input = typedPath(argument);
    const added = (await folderScopes(current)).flatMap((scope, index) =>
      scope?.save ? scope.paths.map((path) => ({ path, index, label: scope.label })) : [],
    );
    if (!added.length) return ui.notify('No folders to remove');
    let picked: (typeof added)[number] | undefined;
    if (input) {
      const wanted = input.replace(/(.)[\\/]+$/, '$1');
      const named = added.filter(({ path }) => lastName(path) === wanted);
      picked =
        added.find(({ path }) => path === wanted) ??
        (new Set(named.map(({ path }) => path)).size === 1 ? named[0] : undefined);
      if (!picked) throw Error('Found none or more than one. Use the full path from /dirs');
    } else {
      const rows = added.map(({ path, label }) => `${path} · ${label}`);
      const chosen = await ui.select('Remove folder from this session', rows);
      if (!chosen) return;
      picked = added[rows.indexOf(chosen)];
    }
    const { path, index, label } = picked;
    const now: FolderScope | undefined = (await folderScopes(current))[index];
    if ((await now?.save?.(without(now.paths, path))) === false) return;
    ui.notify(`Removed ${path} · ${label}`);
  }

  async function autocompact(typed: string, { ui }: ExtensionCommandContext) {
    const tokens = typed === 'default' ? null : parseBudget(typed);
    if (typed && tokens === undefined)
      throw Error('Type a number from 100k to 10m, such as 400k, or default');
    if (tokens !== undefined) await setBudget(link.client, tokens);
    const now = tokens === undefined ? await budget(link.client) : tokens;
    ui.notify(
      now === null
        ? 'Pi summarises a chat when it is almost full · To change it: /autocompact 400k'
        : `Pi summarises every chat at ${now.toLocaleString('en')} tokens · To undo: /autocompact default`,
    );
  }

  async function moveTo(pi: Chosen | undefined) {
    const moved = await link.move(placeOf(pi), async () => {
      await sessions.readExtensions();
      return sessions.open(await sessions.fresh(), undefined, 'new');
    });
    if (moved) await useFromNowOn(pi, (text) => screen().showWarning(text));
    return moved;
  }

  async function login({ ui }: ExtensionCommandContext) {
    const chosen = await choosePlace({
      signIn: () => screen().signInToRadius(),
      select: (title, rows) => ui.select(title, rows),
      say: (text) => ui.notify(text),
    });
    if (!chosen) return;
    const { pi } = chosen;
    const where = pi ? line(pi.name) : 'this computer';
    const already = pi ? link.origin === addressOf(pi) : !link.elsewhere;
    if (already && link.online) return chosen.only || ui.notify(`Already on ${where}`);
    if (await moveTo(pi)) screen().showStatus(`On ${where} from now on · /resume lists its chats`);
  }

  async function logout({ ui }: ExtensionCommandContext) {
    const left = link.elsewhere;
    if (left && !(await moveTo(undefined))) return;
    await signOutOfRadius();
    if (left)
      screen().showStatus(`Left ${line(left)} and signed out of Radius. Now using the Pi Roam on this computer.`);
    else ui.notify('Signed out of Radius. The Pi Roam on this computer needs no sign-in.');
  }

  function sayProblems() {
    const { extensions, errors } = screen().session.resourceLoader.getExtensions();
    const nameOf = (path: string) => path.replace(/^<inline:(.*)>$/, '$1');
    for (const { path, error } of errors) screen().showError(`${nameOf(path)} did not load: ${error}`);
    for (const each of extensions) {
      const name = nameOf(each.path);
      const parts = each.hidden ? [] : agentParts(each);
      if (parts.length && !told.has(name))
        screen().showWarning(
          `${name}: ${parts.join(', ')} ${parts.length > 1 ? 'do' : 'does'} nothing here, because the agent runs in Pi Roam. Put that in the worker.ts of a Pi Roam plugin.`,
        );
      told.add(name);
    }
  }

  let refollow = () => {};
  function extension(pi: ExtensionAPI) {
    let all: Subagent[] = [];
    let following: ReturnType<typeof followSubagents> | undefined;
    let unwork = () => {};

    const open = (conversation?: ConversationKey) => {
      const { session } = sessions.current;
      if (session) void sessions.open(session, conversation).catch((e) => screen().showError(reason(e)));
    };
    const subagents = new Subagents({
      open,
      stop: ({ conversation, name }) => {
        following?.stop(conversation).then(
          () => screen().showStatus(`Stopped ${name}`),
          (error) => screen().showError(reason(error)),
        );
      },
      requestRender: () => screen().ui.requestRender(),
    });

    function follow() {
      const { id, subagent } = sessions.current;
      leave();
      if (!id || !link.online) return pane.report(false);
      following = followSubagents(
        link.client,
        id,
        (now) => subagents.show((all = now), subagent),
        () => {},
      );
      unwork = followWork(link.client, id, (busy) => pane.report(busy, id));
    }
    function leave() {
      following?.close();
      following = undefined;
      unwork();
      unwork = () => {};
    }

    pi.on('session_start', (event, ctx) => {
      ctx.ui.setHeader((_tui, theme) => ({
        render: (width) => [
          '',
          ...banner(
            width,
            theme.bold('Loom'),
            [
              theme.bold('Loom'),
              theme.fg('muted', 'Pi Roam in your terminal.'),
              '',
              `${theme.bold('/hotkeys')} ${theme.fg('dim', 'List the shortcuts.')}`,
            ],
            (row, columns) => truncateToWidth(row, columns, ''),
          ),
          '',
        ],
        invalidate() {},
      }));
      ctx.ui.setWidget('loom.agents', () => subagents.tree);
      ctx.ui.setWidget('loom.agents-list', () => subagents.list, { placement: 'belowEditor' });
      ctx.ui.onTerminalInput((data) => {
        const { editor } = screen();
        if (
          screen().renderer.getFocusedComponent() !== (editor as Component) ||
          editor.isShowingAutocomplete?.()
        )
          return;
        return subagents.handleKey(data, !editor.getText()) ? { consume: true } : undefined;
      });
      follow();
      if (event.reason !== 'startup') sayProblems();
    });
    pi.on('agent_start', () => {
      if (!following) follow();
    });
    pi.on('session_shutdown', () => {
      leave();
      subagents.close();
    });
    refollow = follow;

    pi.registerMessageRenderer<{ name: string; outcome: Subagent['state'] }>(
      'loom.subagent',
      ({ content, details }, { expanded, outputPad }) =>
        new Text(report(details!.name, details!.outcome, String(content), expanded), outputPad, 0),
    );

    const command = (
      name: string,
      description: string,
      handler: (argument: string, ctx: ExtensionCommandContext) => unknown,
      getArgumentCompletions?: Parameters<ExtensionAPI['registerCommand']>[1]['getArgumentCompletions'],
    ) =>
      pi.registerCommand(name, {
        description,
        getArgumentCompletions,
        async handler(argument, ctx) {
          try {
            await handler(argument.trim(), ctx);
          } catch (error) {
            screen().showError(reason(error));
          }
        },
      });
    command(
      'project',
      'Make this folder a project and move this session into it: /project [name]',
      intoProject,
    );
    command('archive', 'Archive this session and start a new one', (_, ctx) => archive(ctx));
    command('restore', 'Bring back an archived session', restore);
    command('agents', 'Open one of this session’s subagents', async (_, { ui }) => {
      opened();
      if (!all.length) return ui.notify('This session has no subagents');
      const costs = new Map(sessions.current.spend?.agents.map(({ name, cost }) => [name, cost]));
      const priced = (name: string) => (costs.get(name) ? `$${costs.get(name)!.toFixed(3)}` : '');
      const rows = [
        ['main', priced('main')],
        ...all.map(({ name, state, task }) => [name, state, priced(name), task.split('\n')[0]]),
      ].map((row) => row.filter(Boolean).join(' · '));
      const picked = await ui.select('Subagents', rows);
      if (picked) open(all[rows.indexOf(picked) - 1]?.conversation);
    });
    command(
      'add-dir',
      'Add a folder to this session or its project: /add-dir [folder]',
      addFolder,
      (prefix) => {
        const { directory } = sessions.current;
        if (!directory) return null;
        const inside = completeDirectories(prefix, directory);
        return inside && /[\\/]$/.test(prefix) ? [{ value: prefix, label: './' }, ...inside] : inside;
      },
    );
    command('dirs', 'List the folders added to this session and its project', async (_, { ui }) => {
      const scopes = await folderScopes(sessions.current);
      const lists = scopes.flatMap((scope) =>
        scope?.paths.length ? `${scope.label}: ${scope.paths.join(', ')}` : [],
      );
      ui.notify(lists.join(' · ') || 'No folders added · /add-dir adds one');
    });
    command('rm-dir', 'Remove an added folder. Its files stay: /rm-dir [folder]', removeFolder);
    command(
      'autocompact',
      'Summarise long chats sooner: /autocompact [400k or default]',
      autocompact,
    );
    command('help', 'Type / for every command, /hotkeys for the keys', (_, { ui }) =>
      ui.notify('Type / to see every command. /hotkeys lists the keys.'),
    );
    command('login', 'Use a Pi Roam on another computer, or go back to this one', (_, ctx) => login(ctx));
    command('logout', 'Sign out of Radius, and go back to the Pi Roam on this computer', (_, ctx) =>
      logout(ctx),
    );
    command('exit', 'Leave without stopping the agent. Same as /quit', (_, ctx) => ctx.shutdown());
  }
  const told = new Set<string>();
  return {
    extension,
    resume,
    reconnected: () => refollow(),
    sayProblems,
    reread: () => told.clear(),
    leave: () => pane.release(),
  };
}
