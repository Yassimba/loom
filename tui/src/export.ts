import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { CURRENT_SESSION_VERSION, exportFromFile, theme } from './tui/pi.ts';
import type { Outline } from './types.ts';

/** A conversation as one of Pi's session files, which `/import` in Pi reads. */
export function sessionFile(entries: Outline[], session: { id: string; name: string; folder: string }) {
  const started = entries[0]?.timestamp ?? new Date().toISOString();
  const lines: object[] = [
    {
      type: 'session',
      version: CURRENT_SESSION_VERSION,
      id: session.id,
      timestamp: started,
      cwd: session.folder,
    },
  ];
  let parentId: string | null = null;
  if (session.name) {
    parentId = 'name';
    lines.push({
      type: 'session_info',
      id: parentId,
      parentId: null,
      timestamp: started,
      name: session.name,
    });
  }
  for (const entry of entries) {
    lines.push({ ...entry, parentId, ...(entry.type === 'compaction' && { firstKeptEntryId: null }) });
    parentId = entry.id;
  }
  return lines.map((each) => JSON.stringify(each) + '\n').join('');
}

/** Pi's `/export`: a page to read, or with a `.jsonl` name a session file. Answers where it is. */
export async function exportSession(
  entries: Outline[],
  session: { id: string; name: string; folder: string },
  to = '',
): Promise<string> {
  const path = resolve(to.replace(/^~(?=\/|$)/, homedir()) || `loom-session-${session.id}.html`);
  const content = sessionFile(entries, session);
  if (path.endsWith('.jsonl')) {
    writeFileSync(path, content);
    return path;
  }
  const folder = mkdtempSync(join(tmpdir(), 'loom-export-'));
  try {
    const file = join(folder, 'session.jsonl');
    writeFileSync(file, content, { mode: 0o600 });
    return await exportFromFile(file, { outputPath: path, themeName: theme.name });
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}
