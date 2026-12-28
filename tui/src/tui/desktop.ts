import child from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { openAsBlob, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import {
  type BashResult,
  copyToClipboard,
  createLocalBashOperations,
  editInExternalEditor,
  executeBashWithOperations,
  extensionForImageMimeType,
  readClipboardFilePaths,
  readClipboardImage,
  readClipboardText,
  type SettingsManager,
} from './pi.ts';

const clipboard = {
  files: readClipboardFilePaths,
  image: readClipboardImage,
  text: readClipboardText,
};

/** What the clipboard holds: files to attach, by their paths on the session's machine, or text. */
export type Pasted = { files: string[] } | { text: string };
/** Copies a file to the session's machine. Answers its path there. */
export type Upload = (name: string, body: Blob) => Promise<string>;

/** Reads the clipboard in Pi's order: copied files, an image, else the text. `upload` is given when the session's agent runs elsewhere. */
export async function paste(upload?: Upload, from = clipboard): Promise<Pasted> {
  const paths = await from.files();
  if (paths) {
    if (paths.some((path) => /\p{Cc}/u.test(path))) throw new Error('File path contains control characters.');
    if (!upload) return { files: paths };
    if (paths.some((path) => statSync(path).isDirectory()))
      throw new Error('Copy files, not folders: this session is on another machine.');
    const files = [];
    for (const path of paths) files.push(await upload(basename(path), await openAsBlob(path)));
    return { files };
  }
  const image = await from.image();
  if (image) {
    const extension = extensionForImageMimeType(image.mimeType) ?? 'png';
    if (upload)
      return { files: [await upload(`image.${extension}`, new Blob([new Uint8Array(image.bytes)]))] };
    const path = join(tmpdir(), `loom-${randomUUID()}.${extension}`);
    writeFileSync(path, image.bytes, { flag: 'wx', mode: 0o600 });
    return { files: [path] };
  }
  return { text: (await from.text()) ?? '' };
}

export const copy = copyToClipboard;

/** Runs a command as Pi's `!` does, in the shell and with the prefix that Pi's settings name. */
export function bash(
  command: string,
  cwd: string,
  settings: SettingsManager,
  options: { onChunk: (text: string) => void; signal: AbortSignal },
): Promise<BashResult> {
  const prefix = settings.getShellCommandPrefix();
  const operations = createLocalBashOperations({ shellPath: settings.getShellPath() });
  return executeBashWithOperations(prefix ? `${prefix}\n${command}` : command, cwd, operations, options);
}

/** Opens a web link from the transcript in the browser. Anything else a reply could name stays unopened. */
export function open(url: string): void {
  if (/^https?:\/\//i.test(url)) child.execFile('/usr/bin/open', [url], () => {});
}

/** Runs the person's editor over `text`, in a private file that is removed afterwards. */
export async function external(text: string, command: string): Promise<string> {
  const edited = await editInExternalEditor({ command, content: text });
  if (edited.status === 'failed') throw Error(edited.message);
  return edited.content;
}

export function suspend(restart: () => void): void {
  // Pausing stdin can leave no active handles to deliver SIGCONT on fg.
  const keepAlive = setInterval(() => {}, 2 ** 30);
  function resume() {
    clearInterval(keepAlive);
    restart();
  }
  process.once('SIGCONT', resume);
  process.kill(process.pid, 'SIGSTOP');
}
