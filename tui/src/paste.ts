import { openAsBlob, statSync } from 'node:fs';
import { basename } from 'node:path';
import { extensionForImageMimeType, readClipboardFilePaths, readClipboardImage } from './pi.ts';

const clipboard = { files: readClipboardFilePaths, image: readClipboardImage };
/** Copies a file to the session's machine. Answers its path there. */
export type Upload = (name: string, body: Blob) => Promise<string>;

/** Puts what the clipboard holds on the machine of a session that works elsewhere. Nothing when it holds only text. */
export async function pasteElsewhere(upload: Upload, from = clipboard): Promise<string[]> {
  const paths = await from.files();
  if (paths) {
    if (paths.some((path) => statSync(path).isDirectory()))
      throw Error('Copy files, not folders: this session is on another machine.');
    const files = [];
    for (const path of paths) files.push(await upload(basename(path), await openAsBlob(path)));
    return files;
  }
  const image = await from.image();
  if (!image) return [];
  const extension = extensionForImageMimeType(image.mimeType) ?? 'png';
  return [await upload(`image.${extension}`, new Blob([new Uint8Array(image.bytes)]))];
}
