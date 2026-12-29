import { ProcessTerminal, stripTerminalSequences } from '@earendil-works/pi-tui';
import { SettingsManager } from '../src/tui/pi.ts';
import { shell } from '../src/tui/shell.ts';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { cycleThinking, modelFacts, models, setModel, setThinking } from '../src/roam/models.ts';
import {
  createSession,
  detail,
  draftBeside,
  draftHere,
  draftScratch,
  latest,
  listSessions,
  moveToProject,
  projectFor,
  searchSessions,
  setAutoCompact,
} from '../src/roam/sessions.ts';
import { archiveSession, listArchived, renameSession, restoreSession } from '../src/roam/session-actions.ts';
import { mention } from '../src/tui/completion.ts';
import { fileAt, searchFiles, uploadFile } from '../src/roam/files.ts';
import { findFolders, folderScopes, saveFolders, sessionFolders } from '../src/roam/folders.ts';
import { followSubagents } from '../src/roam/subagents.ts';
import type { Subagent, View } from '../src/types.ts';
import { listSkills, listTemplates } from '../src/roam/skills.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync, writeFileSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { connect } from '../src/roam/connection.ts';
import { openChat } from '../src/roam/conversation.ts';
import { redeem } from '../src/roam/auth.ts';
import { findRoam } from '../src/roam/install.ts';
import { followSpend, type Spend } from '../src/roam/spend.ts';

test(
  'a passive terminal renders another client’s message, live thinking, streamed text and final reply',
  { timeout: 90000 },
  async (t) => {
    // The native one also spells out a short Windows name such as RUNNER~1, as Roam does.
    const home = realpathSync.native(mkdtempSync(join(tmpdir(), 'pir-test-')));
    const roam = findRoam();
    assert.ok(roam);
    const server = (action: string, ...args: string[]) =>
      execFileSync(
        roam.node,
        [join(roam.pkg, 'dist/pi-roam.js'), action, '--dir', join(home, 'server'), ...args],
        {
          env: {
            ...(process.platform === 'win32' && process.env),
            HOME: home,
            USERPROFILE: home,
            LOCALAPPDATA: join(home, 'AppData', 'Local'),
            PATH: process.env.PATH,
            TMPDIR: home,
          },
          encoding: 'utf8',
          timeout: 45000,
          stdio: ['ignore', 'pipe', 'pipe'],
        },
      );
    let promptTokens = 1200;
    let toCall: { name: string; args: object } | undefined;
    const asked: string[] = [];
    const model = createServer(async (req, res) => {
      let body = '';
      for await (const chunk of req) body += chunk;
      asked.push(body);
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      const calling = toCall;
      toCall = undefined;
      const call = { name: calling?.name, arguments: JSON.stringify(calling?.args) };
      const script = [
        { role: 'assistant' },
        { tool_calls: [{ index: 0, id: 'call-1', type: 'function', function: call }] },
        {},
      ];
      const reply = [
        { role: 'assistant' },
        { reasoning_content: 'Thinking marker' },
        { content: 'First chunk' },
        { content: ' and last chunk' },
        { content: '\n\n```mermaid\nflowchart LR\n' },
        { content: 'A[Old]:::red --> B[New]:::green\n```' },
        {},
      ];
      for (const delta of calling ? script : reply) {
        const chunk = {
          id: 'chatcmpl-demo',
          model: 'dummy',
          object: 'chat.completion.chunk',
          created: 1,
          choices: [
            {
              index: 0,
              delta,
              finish_reason: Object.keys(delta).length ? null : calling ? 'tool_calls' : 'stop',
            },
          ],
        };
        res.write('data: ' + JSON.stringify(chunk) + '\n\n');
        await delay(200);
      }
      const usage = { prompt_tokens: promptTokens, completion_tokens: 40, total_tokens: promptTokens + 40 };
      res.write(
        'data: ' +
          JSON.stringify({
            id: 'chatcmpl-demo',
            model: 'dummy',
            object: 'chat.completion.chunk',
            created: 1,
            choices: [],
            usage,
          }) +
          '\n\n',
      );
      res.end('data: [DONE]\n\n');
    });
    model.listen(0, '127.0.0.1');
    await once(model, 'listening');
    t.after(() => {
      model.closeAllConnections();
      model.close();
    });
    const addr = model.address();
    assert.ok(addr && typeof addr !== 'string');
    mkdirSync(join(home, 'server'));
    writeFileSync(
      join(home, 'server', 'models.json'),
      JSON.stringify({
        providers: {
          fixture: {
            baseUrl: `http://127.0.0.1:${addr.port}/v1`,
            api: 'openai-completions',
            apiKey: 'dummy',
            models: [
              {
                id: 'dummy',
                reasoning: true,
                input: ['text', 'image'],
                contextWindow: 64000,
                cost: { input: 3, output: 15, cacheRead: 0, cacheWrite: 0 },
              },
            ],
          },
        },
      }),
    );
    const log = server('start', '--port', '0');
    t.after(() => {
      server('stop');
      rmSync(home, { recursive: true, force: true });
    });
    const link = log.match(/http:\/\/127\.0\.0\.1:\d+\/_pi-roam\/sign-in\/owner\/#\S+/)?.[0];
    assert.ok(link);
    const origin = new URL(link).origin;
    const token = await redeem(link, origin);
    const a = await connect(origin, token, () => {});
    const b = await connect(origin, token, () => {});
    try {
      const loose = await draftHere(a, home);
      assert.equal(loose.project, '');
      assert.ok((await models(a, loose)).length, 'models are offered without a project');
      assert.equal((await findFolders(a, loose, home)).path, home);
      const first = await createSession(a, loose);
      assert.equal((await latest(a, await listSessions(a), home))?.id, first.id);
      assert.equal((await latest(a, await listSessions(a), join(home, 'server')))?.id, undefined);
      assert.equal((await draftBeside(a, first.id)).location?.folder, home);

      const scratch = await draftScratch(a);
      assert.ok((await models(a, scratch)).length);
      await listSkills(a, scratch);
      assert.deepEqual(await searchFiles(a, scratch, 'server'), []);
      const scratched = await createSession(a, scratch);
      const { location } = await detail(a, scratched.id);
      assert.ok(location && location.folder.startsWith(scratch.scratch!));
      assert.deepEqual(readdirSync(location.folder), []);
      const again = await draftBeside(a, scratched.id);
      assert.deepEqual([again.scratch, again.location?.folder], [scratch.scratch, '']);
      await archiveSession(a, scratched.id);
      const [gone] = await listArchived(a);
      assert.equal(gone.project, '');
      await restoreSession(a, gone);

      // The project takes its first session from Global.
      const made = await projectFor(a, loose.location!, 'Home');
      await moveToProject(a, first.id, made.workspace);
      first.project = made.name;
      assert.equal((await listSessions(a)).find(({ id }) => id === first.id)?.project, 'Home');
      assert.equal((await projectFor(a, loose.location!, 'Other')).workspace, made.workspace);
      assert.ok((await models(a, await detail(a, first.id))).length);
      assert.equal((await detail(a, first.id)).location?.folder, home);
      const nested = mkdtempSync(join(home, 'child-'));
      const skillDir = join(nested, '.pi/skills/example');
      mkdirSync(skillDir, { recursive: true });
      writeFileSync(
        join(skillDir, 'SKILL.md'),
        '---\nname: example\ndescription: An example\ndisable-model-invocation: true\n---\nTest skill',
      );
      const before = (await listSessions(a)).length;
      const draft = await draftHere(a, nested);
      assert.equal(draft.project, first.project);
      assert.ok((await listSkills(a, draft)).some((s) => s.name === 'example'));
      const dummy = (await models(a, draft)).find((m) => m.model === 'dummy')?.key;
      assert.ok(dummy, 'models are offered before there is a session');
      await setModel(a, draft, dummy);
      await saveFolders(a, draft, (await findFolders(a, draft, home)).path ? [home] : []);
      assert.deepEqual(await sessionFolders(a, draft), [home]);
      assert.equal((await listSessions(a)).length, before, 'a draft makes no session');
      const sub = await createSession(a, draft);
      assert.ok(sub);
      assert.equal((await detail(a, sub.id)).model, dummy);
      const row = await createSession(b, await draftBeside(b, sub.id));
      assert.ok(row);
      assert.notEqual(row.id, sub.id);
      assert.equal((await detail(b, row.id)).location?.folder, nested);
      assert.equal(row.project, first.project);
      assert.equal((await latest(b, await listSessions(b), home))?.id, row.id);
      const target = await detail(a, row.id);

      assert.deepEqual(await sessionFolders(a, target), []);
      const extra = join(home, 'Projects', 'extra project');
      mkdirSync(extra, { recursive: true });
      for (const input of [extra, extra + '/', '~/Projects/extra project', '../Projects/extra project'])
        assert.deepEqual(await findFolders(a, target, input), { path: extra }, input);
      assert.ok(
        (await findFolders(a, target, 'extra')).matches?.includes(extra),
        'a project is found by name',
      );
      await assert.rejects(findFolders(a, target, './missing'));
      await saveFolders(a, target, [extra]);
      assert.deepEqual(await sessionFolders(b, target), [extra], 'every client sees the folder');
      await saveFolders(b, target, []);
      assert.deepEqual(await sessionFolders(a, target), []);
      // Kept in the project by one session, for the one whose agent is asked below.
      const [, project] = await folderScopes(a, await detail(a, first.id));
      assert.equal(project?.label, `Every session in ${first.project}`);
      assert.deepEqual(project?.paths, []);
      await project?.save?.([extra]);
      assert.deepEqual((await folderScopes(b, target))[1]?.paths, [extra], 'its other sessions list it');
      assert.deepEqual((await folderScopes(b, await draftHere(b, nested)))[1]?.paths, [extra]);
      assert.deepEqual(await sessionFolders(b, target), [], 'and keep their own apart');
      const name = (await models(a, target)).find((m) => m.model === 'dummy')?.key;
      assert.ok(name);
      await setModel(a, target, name);
      const skills = await listSkills(a, target);
      assert.ok(skills.some((s) => s.name === 'example'));
      const seen = Promise.withResolvers<void>();
      const terminal = ProcessTerminal.prototype;
      let frames = '';
      let key!: (input: string) => void;
      t.mock.method(terminal, 'start', (input: (s: string) => void) => {
        key = input;
      });
      for (const method of ['stop', 'hideCursor', 'showCursor'] as const)
        t.mock.method(terminal, method, () => {});
      t.mock.method(terminal, 'write', (text: string) => {
        frames += stripTerminalSequences(text);
      });
      const noop = () => {};
      const ui = shell(
        { commands: [], submit: async () => {}, run: noop },
        undefined,
        SettingsManager.inMemory({ tuiMode: 'regular', hideThinkingBlock: true }),
      );
      t.after(() => ui.close());
      key('\x14');
      const reader = await openChat(
        b,
        target,
        (v) => {
          ui.render(v);
          if (v.items.some((i) => i.kind === 'error')) seen.reject(Error('model error'));
          if (
            !v.busy &&
            v.items.some(
              (i) =>
                i.kind === 'assistant' &&
                i.text.startsWith('First chunk and last chunk') &&
                i.text.endsWith('```'),
            )
          )
            seen.resolve();
        },
        seen.reject,
      );
      const writer = await openChat(a, target, () => {}, seen.reject);
      await writer.submit('/skill:example Round trip', crypto.randomUUID(), { skills });
      writer.close();
      a.close();
      await Promise.race([
        seen.promise,
        delay(8000, undefined, { ref: false }).then(() => {
          throw Error('missing reply');
        }),
      ]);
      await delay(120);
      assert.ok(asked.at(-1)!.includes('extra project'), 'the agent hears of the project’s folder');
      assert.match(frames, /Round trip/);
      assert.match(frames, /Thinking marker/);
      assert.match(frames, /First chunk/);
      assert.match(frames, /last chunk/);
      assert.match(frames, /Old .*▶.*New/);
      assert.doesNotMatch(frames, /flowchart LR|:::green/);
      reader.close();
      let count = 0;
      const reopened = await openChat(
        b,
        target,
        (v) => {
          count = v.items.filter((i) => i.kind === 'user' && i.text === '@example Round trip').length;
        },
        seen.reject,
      );
      assert.equal(count, 1);
      reopened.close();

      assert.match(frames, /↑1\.2k ↓40/, 'Pi’s footer shows what the reply used');
      const facts = await modelFacts(b, await detail(b, row.id));
      assert.deepEqual(
        { ...facts, provider: typeof facts?.provider, piProvider: typeof facts?.piProvider },
        {
          model: 'dummy',
          provider: 'string',
          piProvider: 'string',
          providers: 1,
          thinkingLevels: ['off', 'minimal', 'low', 'medium', 'high'],
          contextWindow: 64000,
        },
      );

      let view: View = { items: [], busy: false, canSend: false, canStop: false };
      const until = async (what: string, met: () => boolean) => {
        for (let i = 0; i < 400 && !met(); i++) await delay(20);
        assert.ok(met(), `timed out waiting for ${what}`);
      };
      const queue = await openChat(b, target, (v) => (view = v), seen.reject);
      await queue.submit('Start working', crypto.randomUUID());
      await until('the run to start', () => view.busy);
      await queue.submit('second thought', crypto.randomUUID(), undefined, 'followUp');
      await until(
        'the follow-up to queue',
        () => view.queued?.some((q) => q.mode === 'followUp' && q.text === 'second thought') === true,
      );
      assert.equal(await queue.dequeue(), 'second thought');
      await until('the run to finish', () => !view.busy);
      assert.equal(await queue.dequeue(), '', 'nothing of mine is left to take back');
      assert.ok(
        !view.items.some((i) => i.text === 'second thought'),
        'a dequeued message never reaches the agent',
      );
      assert.ok(
        queue.outline().some((entry) => entry.type === 'message' && entry.message.role === 'assistant'),
      );

      const templates = join(nested, '.pi/prompts');
      mkdirSync(templates, { recursive: true });
      writeFileSync(
        join(templates, 'greet.md'),
        '---\ndescription: Greet\nargument-hint: <who>\n---\nTemplate marker for $1',
      );
      assert.deepEqual(
        (await listTemplates(b, target)).find((each) => each.name === 'greet'),
        { name: 'greet', description: 'Greet', argumentHint: '<who>' },
      );
      await queue.submit('/greet Ada', crypto.randomUUID());
      await until('the template run', () => view.busy);
      await queue.submit('never sent', crypto.randomUUID(), undefined, 'followUp');
      await until('the message to queue', () => view.queued?.length === 1);
      await until('the model to be asked', () => asked.at(-1)!.includes('Template marker for Ada'));
      assert.equal(await queue.abort(), 'never sent', 'a stop gives the queued message back');
      await until('the stop', () => !view.busy);
      assert.equal(queue.said()[0], '@example Round trip');

      // Files: found by name, mentioned with their contents, copied over, and drawn when a tool reads a picture.
      const png =
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
      writeFileSync(join(nested, 'my notes.md'), 'Notes marker');
      writeFileSync(join(nested, 'dot.png'), Buffer.from(png, 'base64'));
      assert.ok((await searchFiles(b, target, 'notes')).some((found) => found.path === 'my notes.md'));
      const copy = await uploadFile(b, target, origin, 'pasted.png', new Blob([Buffer.from(png, 'base64')]));
      assert.match(copy, /pasted\.png$/);
      const file = (path: string) => fileAt(b, target, path);
      assert.equal(await file('gone.md'), undefined);
      const pictures = await openChat(
        b,
        target,
        (v) => (view = v),
        seen.reject,
        () => true,
      );
      await pictures.submit(`Read @"my notes.md" and ${mention(copy)}, not @gone.md`, crypto.randomUUID(), {
        skills: [],
        file,
      });
      await until('the mention run', () => view.busy);
      await until('the end of the mention run', () => !view.busy);
      assert.match(asked.at(-1)!, /Notes marker/, 'the model gets what the file says');
      assert.ok(asked.at(-1)!.includes('data:image/'), 'and sees the pasted picture');
      assert.match(
        pictures.said().at(-1)!,
        /^Read @"my notes\.md" and @"?[^"]+pasted\.png"?, not @gone\.md$/,
      );
      toCall = { name: 'read', args: { path: join(nested, 'dot.png') } };
      await pictures.submit('Look at the dot', crypto.randomUUID());
      await until('the picture', () =>
        view.items.some((item) =>
          item.tool?.result?.content.some((part) => part.type === 'image' && part.data?.length > 20),
        ),
      );
      await until('the end of the picture run', () => !view.busy);
      // A subagent: followed from its start to its report, and opened like any conversation.
      const states = new Set<string>();
      let subagents: Subagent[] = [];
      const follower = followSubagents(
        b,
        row.id,
        (all) => {
          subagents = all;
          for (const one of all) if (one.task) states.add(one.state);
          assert.ok(!all.some((one) => one.endedAt && !one.task), 'it has not ended before it started');
        },
        seen.reject,
      );
      const code = `await tools.pi__subagents__tools__spawn({ name: 'scout', task: 'Scout marker' }); return 'started';`;
      toCall = { name: 'codemode', args: { code } };
      await pictures.submit('Send a scout', crypto.randomUUID());
      await until('the subagent to answer', () => states.has('answered'));
      assert.deepEqual([...states], ['running', 'answered']);
      const [scout] = subagents;
      assert.equal(scout.name, 'scout');
      assert.equal(scout.task, 'Scout marker');
      assert.ok(scout.usage!.input > 0);
      await until('its report', () =>
        view.items.some((item) => item.kind === 'user' && item.from?.kind === 'subagent'),
      );
      await until('the end of the report run', () => !view.busy);
      const itsOwn = await detail(b, row.id, scout.conversation);
      assert.equal(itsOwn.conversation, scout.conversation);
      assert.equal(itsOwn.model, dummy);
      let scouted: View | undefined;
      const scoutChat = await openChat(b, itsOwn, (v) => (scouted = v), seen.reject);
      assert.ok(scouted!.items.some((item) => item.text === 'Scout marker'));
      scoutChat.close();
      follower.close();

      const whole = await pictures.whole();
      assert.ok(whole.length > 5 && whole[0].type === 'message' && whole[0].message.role === 'user');
      assert.ok(JSON.stringify(whole).includes('"data":"iVBOR'), 'an export carries the pictures');
      assert.ok(pictures.usage().input > 0);
      const cost = Promise.withResolvers<Spend>();
      const unspend = followSpend(b, target.session, (spend) => spend.total > 0 && cost.resolve(spend));
      assert.equal(
        (await cost.promise).agents.some(({ name }) => name === 'main'),
        true,
      );
      unspend();
      await setAutoCompact(b, target, false);
      assert.equal((await detail(b, row.id)).autoCompact, false);
      await setAutoCompact(b, target, true);
      assert.equal((await detail(b, row.id)).autoCompact, true);
      pictures.close();

      // A model that says its 64k context is nearly full makes Roam compact without being asked.
      const doing = new Set<View['compacting']>();
      const auto = await openChat(b, target, (v) => doing.add(v.compacting), seen.reject);
      assert.equal((await detail(b, row.id)).autoCompact, true);
      for (const [n, tokens] of [1200, 60_000, 1200].entries()) {
        promptTokens = tokens;
        const before = view.items.length;
        await queue.submit(`Long ${n} ` + 'lorem ipsum '.repeat(8000), crypto.randomUUID());
        await until(`run ${n}`, () => view.items.length > before);
        await until(`the end of run ${n}`, () => !view.busy);
      }
      await until('the summary', () => view.items.some((item) => item.kind === 'compaction'));
      assert.ok(doing.has('threshold'), 'the screen says it is auto-compacting');
      auto.close();
      queue.close();

      await setThinking(b, await detail(b, row.id), 'low');
      assert.equal((await detail(b, row.id)).thinking, 'low');
      await cycleThinking(b, await detail(b, row.id));
      assert.equal((await detail(b, row.id)).thinking, 'medium');

      let hits: string[] = [];
      for (let i = 0; i < 50 && !hits.includes(row.id); i++) {
        hits = await searchSessions(b, 'round trip');
        await delay(100);
      }
      assert.deepEqual(hits, [row.id], 'a session is found by what was said in it');
      await renameSession(b, row.id, 'Renamed in the picker');
      assert.equal((await listSessions(b)).find((s) => s.id === row.id)?.name, 'Renamed in the picker');
      await archiveSession(b, row.id);
      assert.ok(!(await listSessions(b)).some((s) => s.id === row.id), 'an archived session leaves the list');
      assert.ok(
        (await listSessions(b)).some((s) => s.id === sub.id),
        'its sibling stays',
      );
      const [archived, ...others] = await listArchived(b);
      assert.equal(others.length, 0);
      assert.equal(archived.id, row.id);
      assert.equal(archived.name, 'Renamed in the picker');
      assert.equal(archived.project, row.project);
      await restoreSession(b, archived);
      assert.deepEqual(await listArchived(b), []);
      assert.ok(
        (await listSessions(b)).some((s) => s.id === row.id),
        'a restored session is back in the list',
      );
    } finally {
      a.close();
      b.close();
    }
  },
);
