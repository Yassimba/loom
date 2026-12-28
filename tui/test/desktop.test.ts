import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { external, paste } from '../src/tui/desktop.ts';

const folder = mkdtempSync(join(tmpdir(), 'loom-desktop-'));
test.after(() => rmSync(folder, { recursive: true, force: true }));

const images: string[] = [];
test.after(() => images.forEach((path) => rmSync(path, { force: true })));
/** A clipboard holding one thing, as Pi's readers would report it. */
const holding = (held: { files?: string[]; image?: Uint8Array; text?: string }) => ({
  files: async () => held.files ?? null,
  image: async () => (held.image ? { bytes: held.image, mimeType: 'image/webp' } : null),
  text: async () => held.text ?? null,
});

test('pastes in Pi’s order: copied files as paths, an image as a private file, else the text', async () => {
  assert.equal(await paste(false, holding({ text: 'two\nlines' })), 'two\nlines');
  assert.equal(await paste(true, holding({})), '');

  const files = ['/work/notes with spaces.md', '/work/b.txt'];
  assert.equal(await paste(true, holding({ files, text: 'notes with spaces.md' })), files.join('\n'));
  await assert.rejects(
    paste(false, holding({ files })),
    /on this Mac/,
    'a remote agent could not read the path',
  );
  await assert.rejects(paste(true, holding({ files: ['/work/a\x1b[2J'] })), /control characters/);

  const bytes = new Uint8Array([1, 2, 3, 250]);
  const image = await paste(true, holding({ image: bytes, text: 'ignored' }));
  images.push(image);
  assert.match(image, /loom-.*\.webp$/);
  assert.deepEqual(new Uint8Array(readFileSync(image)), bytes);
  assert.equal(statSync(image).mode & 0o777, 0o600, 'only the person can read the pasted image');
  await assert.rejects(paste(false, holding({ image: bytes })), /on this Mac/);
});

test('the external editor gets the draft in a private file that is removed afterwards', (t) => {
  const editor = join(folder, 'editor.sh');
  const seen = join(folder, 'seen');
  writeFileSync(editor, `#!/bin/sh\nprintf '%s' "$2" > '${seen}'\nprintf ' %s\\n' "$1" >> "$2"\n`);
  chmodSync(editor, 0o700);
  const { VISUAL, EDITOR } = process.env;
  t.after(() => Object.assign(process.env, { VISUAL, EDITOR }));
  Object.assign(process.env, { VISUAL: `${editor} appended`, EDITOR: 'false' });
  assert.equal(external('draft'), 'draft appended');
  assert.equal(existsSync(readFileSync(seen, 'utf8')), false);
  process.env.VISUAL = 'false';
  assert.throws(() => external('draft'));
});

test('suspend stops this process alone and repaints once the shell continues it', async () => {
  const child = spawn(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      `import { suspend } from ${JSON.stringify(new URL('../src/tui/desktop.ts', import.meta.url).href)};
       console.log('stopping');
       suspend(() => console.log('back'));`,
    ],
    { stdio: ['ignore', 'pipe', 'inherit'] },
  );
  let out = '';
  child.stdout.on('data', (chunk) => (out += chunk));
  await once(child.stdout, 'data');
  const state = () =>
    execFileSync('/bin/ps', ['-o', 'state=', '-p', String(child.pid)], { encoding: 'utf8' });
  for (let i = 0; i < 50 && !state().startsWith('T'); i++) await new Promise((r) => setTimeout(r, 20));
  assert.match(state(), /^T/, 'the child is stopped, as a shell job would be');
  assert.equal(out, 'stopping\n');
  child.kill('SIGCONT');
  const [code] = await once(child, 'exit');
  assert.equal(code, 0);
  assert.equal(out, 'stopping\nback\n');
});
