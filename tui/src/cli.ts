#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { leave, login } from './login.ts';
import { placeOf } from './roam/place.ts';
import { chosenPi } from './roam/radius.ts';
import { listSessions } from './roam/sessions.ts';
import { run } from './app.ts';
import { line, reason } from './text.ts';
import { version } from './update.ts';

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
      code: { type: 'boolean' },
    },
  });
  if (values.version) {
    console.log(`loom ${version()} · Pi Roam terminal`);
    return;
  }
  if (values.help) {
    console.log(`loom  ·  Pi Roam in your terminal

  loom login          Use a Pi Roam on another computer, through Radius. Same as /login in a chat
                      --code signs in to Radius on another device, or with another account
                      <link> signs in here with a link that Pi Roam made for you
  loom doctor         Check connection and identity
  loom sessions       List accessible sessions
  loom -r             Choose a session
  loom -c             Continue in this project or folder
  loom --session ID   Open a specific session
  loom [prompt]       New chat in this folder, and in its project if it has one
  loom --scratch      New chat in a new empty folder, without a project
  loom update         Install the newest loom
  loom logout         End the sign-in, and go back to the Pi Roam on this computer

  /help for commands · Ctrl+D exits without stopping the agent`);
    return;
  }
  const mode = [values.session !== undefined, values.continue, values.resume, values.scratch].filter(
    Boolean,
  ).length;
  if (mode > 1 || values.session === '') throw Error('Choose one of --session ID, -r, -c or --scratch.');
  const [first, link] = mode ? [] : positionals;
  const action = positionals.length === 1 || (first === 'login' && positionals.length === 2) ? first : '';
  if (action === 'logout') {
    await leave();
    console.log('Signed out.');
    return;
  }
  // A link in quotes or not, but no message that starts with the word.
  if (action === 'login' && link !== undefined && !/^https?:/.test(link))
    throw Error('loom login takes a sign-in link, or nothing.');
  if (action === 'login' && !(await login({ link, code: !!values.code }))) {
    console.log('Nothing changed.');
    return;
  }
  const roam = placeOf(chosenPi());
  const origin = await roam.discover(AbortSignal.timeout(10_000));
  const place = roam.elsewhere
    ? `Pi Roam “${line(roam.elsewhere)}”, through Radius`
    : 'the Pi Roam on this computer';
  if (action === 'doctor' || action === 'login' || action === 'sessions') {
    const c = await roam.connect(origin, () => {});
    try {
      const rows = await listSessions(c);
      if (action === 'sessions')
        for (const s of rows) console.log(line(`${s.id}  ${s.project || 'Global'}  ${s.name}`));
      else console.log(`Connected to ${place} as ${line(c.name)}. It has ${rows.length} sessions.`);
      if (action === 'login') console.log('Type loom to start.');
    } finally {
      c.close();
    }
    return;
  }
  if (!process.stdin.isTTY || !process.stdout.isTTY) throw Error('Interactive mode requires a terminal.');
  await run(origin, { ...values, prompt: positionals.join(' ') }, roam);
}
main().catch((e) => {
  console.error('loom:', reason(e).split('\n').map(line).join('\n'));
  for (let cause = e?.cause; cause; cause = cause.cause) console.error('Error details:', line(reason(cause)));
  process.exitCode = 1;
});
