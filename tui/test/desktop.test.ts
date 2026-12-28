import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import test from 'node:test';
import { bash, external, paste } from '../src/tui/desktop.ts';
import { SettingsManager } from '../src/tui/pi.ts';

const windows = process.platform === 'win32';
const folder = mkdtempSync(join(tmpdir(), 'loom-desktop-'));
test.after(() => rmSync(folder, { recursive: true, force: true }));

const images: string[] = [];
test.after(() => images.forEach((path) => rmSync(path, { force: true })));
const holding = (held: { files?: string[]; image?: Uint8Array; text?: string }) => ({
  files: async () => held.files ?? null,
  image: async () => (held.image ? { bytes: held.image, mimeType: 'image/webp' } : null),
  text: async () => held.text ?? null,
});

test('pastes in Pi’s order: copied files, an image as a private file, else the text', async () => {
  assert.deepEqual(await paste(undefined, holding({ text: 'two\nlines' })), { text: 'two\nlines' });
  assert.deepEqual(await paste(undefined, holding({})), { text: '' });

  const files = ['/work/notes with spaces.md', '/work/b.txt'];
  assert.deepEqual(await paste(undefined, holding({ files, text: 'b.txt' })), { files });
  await assert.rejects(paste(undefined, holding({ files: ['/work/a\x1b[2J'] })), /control characters/);

  const bytes = new Uint8Array([1, 2, 3, 250]);
  const pasted = await paste(undefined, holding({ image: bytes, text: 'ignored' }));
  assert.ok('files' in pasted);
  const [image] = pasted.files;
  images.push(image);
  assert.match(image, /loom-.*\.webp$/);
  assert.deepEqual(new Uint8Array(readFileSync(image)), bytes);
  // Windows has no such modes, and its temporary folder is the person's own.
  if (!windows)
    assert.equal(statSync(image).mode & 0o777, 0o600, 'only the person can read the pasted image');
});

test('for a session on another machine, pasted files and images are copied there', async () => {
  const sent: [string, string][] = [];
  const upload = async (name: string, body: Blob) => {
    sent.push([name, await body.text()]);
    return `/uploads/${name}`;
  };
  const local = join(folder, 'my notes.md');
  writeFileSync(local, 'some notes');
  assert.deepEqual(await paste(upload, holding({ files: [local] })), { files: ['/uploads/my notes.md'] });
  const image = new TextEncoder().encode('pixels');
  assert.deepEqual(await paste(upload, holding({ image })), { files: ['/uploads/image.webp'] });
  assert.deepEqual(sent, [
    ['my notes.md', 'some notes'],
    ['image.webp', 'pixels'],
  ]);
  await assert.rejects(paste(upload, holding({ files: [folder] })), /not folders/);
});

test('the external editor gets the draft in a private file that is removed afterwards', async () => {
  const editor = join(folder, 'editor.mjs');
  const seen = join(folder, 'seen');
  writeFileSync(
    editor,
    `import { appendFileSync, writeFileSync } from 'node:fs';
     const [word, draft] = process.argv.slice(2);
     writeFileSync(${JSON.stringify(seen)}, draft);
     appendFileSync(draft, ' ' + word + '\\n');`,
  );
  assert.equal(await external('draft', `node ${editor} appended`), 'draft appended');
  assert.equal(existsSync(readFileSync(seen, 'utf8')), false);
  await assert.rejects(external('draft', 'node -e process.exit(1)'), /exited with code 1/);
});

test('a command runs in the session’s folder, with Pi’s prefix, until it is stopped', async () => {
  const settings = SettingsManager.inMemory({ shellCommandPrefix: 'greeting=hello' });
  const signal = new AbortController().signal;
  let seen = '';
  const onChunk = (text: string) => void (seen += text);
  const done = await bash('echo "$greeting from $(basename "$PWD")"; exit 3', folder, settings, {
    onChunk,
    signal,
  });
  assert.equal(done.output.trim(), `hello from ${basename(folder)}`);
  assert.equal(seen.trim(), done.output.trim());
  assert.equal(done.exitCode, 3);

  const stop = new AbortController();
  const slow = bash('sleep 30', folder, settings, { onChunk, signal: stop.signal });
  setTimeout(() => stop.abort(), 100);
  assert.equal((await slow).cancelled, true);
});

test(
  'suspend stops this process alone and repaints once the shell continues it',
  { skip: windows },
  async () => {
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
  },
);
