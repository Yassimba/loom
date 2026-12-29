import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { pasteElsewhere } from '../src/paste.ts';

test('for a session on another machine, pasted files and images are copied there', async (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'loom-paste-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const file = join(folder, 'notes.md');
  writeFileSync(file, 'words');
  const sent: [string, string][] = [];
  const upload = async (name: string, body: Blob) => {
    sent.push([name, await body.text()]);
    return `/uploads/${name}`;
  };
  const from = (files?: string[], bytes?: Uint8Array) => ({
    files: async () => files,
    image: async () => (bytes ? { bytes, mimeType: 'image/png' } : null),
  });
  assert.deepEqual(await pasteElsewhere(upload, from([file]) as never), ['/uploads/notes.md']);
  assert.deepEqual(await pasteElsewhere(upload, from(undefined, new Uint8Array([65])) as never), [
    '/uploads/image.png',
  ]);
  assert.deepEqual(sent, [
    ['notes.md', 'words'],
    ['image.png', 'A'],
  ]);
  assert.deepEqual(await pasteElsewhere(upload, from() as never), [], 'text is Pi’s to paste');
  await assert.rejects(pasteElsewhere(upload, from([folder]) as never), /not folders/);
});
