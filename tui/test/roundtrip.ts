import { ProcessTerminal, stripTerminalSequences } from '@earendil-works/pi-tui';
import { SettingsManager } from '../src/tui/pi.ts';
import { shell } from '../src/tui/shell.ts';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { cycleThinking, modelFacts, models, setModel, setThinking } from '../src/roam/sessions.ts';
import { archiveSession, renameSession } from '../src/roam/session-actions.ts';
import { findFolders, saveFolders, sessionFolders } from '../src/roam/folders.ts';
import type { View } from '../src/types.ts';
import { listSkills } from '../src/roam/skills.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { connect } from '../src/roam/connection.ts';
import { detail, listSessions, latest, createSession, draftBeside, draftHere } from '../src/roam/sessions.ts';
import { openChat } from '../src/roam/conversation.ts';
import { parseLink } from '../src/roam/auth.ts';

test(
  'a passive terminal renders another client’s message, live thinking, streamed text and final reply',
  { timeout: 60000 },
  async (t) => {
    const home = realpathSync(mkdtempSync(join(tmpdir(), 'pir-test-')));
    const pkg = realpathSync('node_modules/@earendil-works/pi-roam');
    const server = (action: string, ...args: string[]) =>
      execFileSync(
        resolve(pkg, '../../../../node/bin/node'),
        [join(pkg, 'dist/pi-roam.js'), action, '--dir', join(home, 'server'), ...args],
        {
          env: { HOME: home, PATH: process.env.PATH, TMPDIR: home },
          encoding: 'utf8',
          timeout: 45000,
          stdio: ['ignore', 'pipe', 'pipe'],
        },
      );
    const model = createServer(async (req, res) => {
      req.resume();
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      for (const delta of [
        { role: 'assistant' },
        { reasoning_content: 'Thinking marker' },
        { content: 'First chunk' },
        { content: ' and last chunk' },
        { content: '\n\n```mermaid\nflowchart LR\n' },
        { content: 'A[Old]:::red --> B[New]:::green\n```' },
        {},
      ]) {
        const chunk = {
          id: 'chatcmpl-demo',
          model: 'dummy',
          object: 'chat.completion.chunk',
          created: 1,
          choices: [{ index: 0, delta, finish_reason: Object.keys(delta).length ? null : 'stop' }],
        };
        res.write('data: ' + JSON.stringify(chunk) + '\n\n');
        await delay(200);
      }
      const usage = { prompt_tokens: 1200, completion_tokens: 40, total_tokens: 1240 };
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
    const { token, path } = parseLink(link, origin);
    const response = await fetch(origin + path, {
      method: 'POST',
      redirect: 'error',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token }),
    });
    const auth = await response.json();
    const a = await connect(origin, auth.token, () => {});
    const b = await connect(origin, auth.token, () => {});
    try {
      assert.equal(await createSession(a, await draftHere(a, home), async () => false), undefined);
      const first = await createSession(a, await draftHere(a, home), async () => true);
      assert.ok(first);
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
      const sub = await createSession(a, draft, async () => assert.fail('should reuse project'));
      assert.ok(sub);
      assert.equal((await detail(a, sub.id)).model, dummy);
      const row = await createSession(b, await draftBeside(b, sub.id), async () => assert.fail('no project'));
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
        { submit: async () => {}, run: noop },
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
      await writer.submit('/skill:example Round trip', crypto.randomUUID(), skills);
      writer.close();
      a.close();
      await Promise.race([
        seen.promise,
        delay(8000, undefined, { ref: false }).then(() => {
          throw Error('missing reply');
        }),
      ]);
      await delay(120);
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

      assert.match(frames, /↑1\.2k ↓40 \$0\.004/, 'Pi’s footer shows what the reply cost');
      const facts = await modelFacts(b, await detail(b, row.id));
      assert.deepEqual(
        { ...facts, provider: typeof facts?.provider },
        { model: 'dummy', provider: 'string', providers: 1, reasoning: true, contextWindow: 64000 },
      );

      let view: View = { items: [], busy: false, canSend: false, canStop: false };
      const until = async (what: string, met: () => boolean) => {
        for (let i = 0; i < 400 && !met(); i++) await delay(20);
        assert.ok(met(), `timed out waiting for ${what}`);
      };
      const queue = await openChat(b, target, (v) => (view = v), seen.reject);
      await queue.submit('Start working', crypto.randomUUID());
      await until('the run to start', () => view.busy);
      await queue.submit('second thought', crypto.randomUUID(), [], 'followUp');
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
      queue.close();

      await setThinking(b, await detail(b, row.id), 'low');
      assert.equal((await detail(b, row.id)).thinking, 'low');
      await cycleThinking(b, await detail(b, row.id));
      assert.equal((await detail(b, row.id)).thinking, 'medium');

      await renameSession(b, row.id, 'Renamed in the picker');
      assert.equal((await listSessions(b)).find((s) => s.id === row.id)?.name, 'Renamed in the picker');
      await archiveSession(b, row.id);
      assert.ok(!(await listSessions(b)).some((s) => s.id === row.id), 'an archived session leaves the list');
      assert.ok(
        (await listSessions(b)).some((s) => s.id === sub.id),
        'its sibling stays',
      );
    } finally {
      a.close();
      b.close();
    }
  },
);
