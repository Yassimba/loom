import child from 'node:child_process';
import { copyToClipboard } from '@earendil-works/pi-coding-agent';
import {
  readClipboardFilePaths,
  readClipboardText,
} from '../../node_modules/@earendil-works/pi-coding-agent/dist/utils/clipboard.js';
import {
  extensionForImageMimeType,
  readClipboardImage,
} from '../../node_modules/@earendil-works/pi-coding-agent/dist/utils/clipboard-image.js';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Pi's own clipboard readers. Its entry point exports only the writer; see theme.ts for why Loom may reach the files.
const clipboard = {
  files: readClipboardFilePaths,
  image: readClipboardImage,
  text: readClipboardText,
};

/**
 * What the clipboard holds, as text to insert, in Pi's order: copied files as their paths, an image as a file the
 * agent can read, else the text. `local` says whether the session's agent runs on this Mac and so can read them.
 */
export async function paste(local: boolean, from = clipboard): Promise<string> {
  const paths = await from.files();
  if (paths) {
    if (!local) throw new Error('Paste files and images in a session on this Mac.');
    if (paths.some((path) => /\p{Cc}/u.test(path))) throw new Error('File path contains control characters.');
    return paths.join('\n');
  }
  const image = await from.image();
  if (image) {
    if (!local) throw new Error('Paste files and images in a session on this Mac.');
    const path = join(tmpdir(), `loom-${randomUUID()}.${extensionForImageMimeType(image.mimeType) ?? 'png'}`);
    writeFileSync(path, image.bytes, { flag: 'wx', mode: 0o600 });
    return path;
  }
  return (await from.text()) ?? '';
}

export const copy = copyToClipboard;

/** Opens a web link from the transcript in the browser. Anything else a reply could name stays unopened. */
export function open(url: string): void {
  if (/^https?:\/\//i.test(url)) child.execFile('/usr/bin/open', [url], () => {});
}

export function external(text: string): string {
  const [editor, ...args] = (process.env.VISUAL || process.env.EDITOR || 'nano').trim().split(/\s+/);
  const directory = mkdtempSync(join(tmpdir(), 'loom-editor-'));
  try {
    const file = join(directory, 'prompt.md');
    writeFileSync(file, text, { mode: 0o600 });
    child.execFileSync(editor, [...args, file], { stdio: 'inherit' });
    return readFileSync(file, 'utf8')
      .replace(/^\uFEFF/, '')
      .replace(/\r?\n$/, '');
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

export function suspend(restart: () => void): void {
  // Pausing stdin can leave no active handles to deliver SIGCONT on fg.
  const keepAlive = setInterval(() => {}, 2 ** 30);
  function resume() {
    clearInterval(keepAlive);
    restart();
  }
  process.once('SIGCONT', resume);
  try {
    process.kill(process.pid, 'SIGSTOP');
  } catch (error) {
    process.off('SIGCONT', resume);
    resume();
    throw error;
  }
}
