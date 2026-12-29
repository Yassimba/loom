#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { discover, login, logout, saved } from './roam/auth.ts';
import { connect } from './roam/connection.ts';
import { listSessions } from './roam/sessions.ts';
import { run } from './app.ts';
import { line, reason } from './tui/text.ts';

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      version: { type: 'boolean', short: 'V' },
      help: { type: 'boolean', short: 'h' },
      resume: { type: 'boolean', short: 'r' },
      continue: { type: 'boolean', short: 'c' },
      scratch: { type: 'boolean' },
      session: { type: 'string' },
    },
  });
  if (values.version) {
    const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
    console.log(`loom ${pkg.version} · Pi Roam terminal`);
    return;
  }
  if (values.help) {
    console.log(`loom  ·  Pi Roam in your terminal

  loom login          Sign in with a one-time local device link
  loom doctor         Check connection and identity
  loom sessions       List accessible sessions
  loom -r             Choose a session
  loom -c             Continue in this project or folder
  loom --session ID   Open a specific session
  loom [prompt]       New chat in this folder, and in its project if it has one
  loom --scratch      New chat in a new empty folder, without a project
  loom logout         Revoke this client's sign-in

  /help for commands · Ctrl+D exits without stopping the agent`);
    return;
  }
  const mode = [values.session !== undefined, values.continue, values.resume, values.scratch].filter(
    Boolean,
  ).length;
  if (mode > 1 || values.session === '') throw Error('Choose one of --session ID, -r, -c or --scratch.');
  const action = !mode && positionals.length === 1 ? positionals[0] : '';
  const origin = await discover();
  if (action === 'logout') {
    await logout(origin);
    console.log('Signed out.');
    return;
  }
  if (action === 'login') await login(origin);
  if (action === 'doctor' || action === 'login' || action === 'sessions') {
    if (action === 'doctor') console.log(`Roam  ${origin}`);
    const c = await connect(origin, saved(origin), () => {});
    try {
      const rows = await listSessions(c);
      if (action === 'sessions')
        for (const s of rows) console.log(line(`${s.id}  ${s.project || 'Global'}  ${s.name}`));
      else console.log(`Chord connected · ${line(c.name)} · ${rows.length} sessions`);
    } finally {
      c.close();
    }
    return;
  }
  if (!process.stdin.isTTY || !process.stdout.isTTY) throw Error('Interactive mode requires a terminal.');
  await run(origin, { ...values, prompt: positionals.join(' ') });
}
main().catch((e) => {
  console.error('loom:', reason(e).split('\n').map(line).join('\n'));
  for (let cause = e?.cause; cause; cause = cause.cause) console.error('Error details:', line(reason(cause)));
  process.exitCode = 1;
});
