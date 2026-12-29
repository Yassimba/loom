import { createHash } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

/** Puts each of `files` in `folder`, unless it is there already. A file that is not exactly the one we chose is refused. */
export async function download(folder, files) {
  await mkdir(folder, { recursive: true });
  await Promise.all(
    files.map(async ({ name, url, sha256 }) => {
      const path = join(folder, name);
      const right = (bytes) => createHash("sha256").update(bytes).digest("hex") === sha256;
      const there = await readFile(path).catch(() => undefined);
      if (there && right(there)) return;
      const answer = await fetch(url);
      if (!answer.ok) throw new Error(`session-meaning: ${name} could not be downloaded (${answer.status})`);
      const bytes = Buffer.from(await answer.arrayBuffer());
      if (!right(bytes)) throw new Error(`session-meaning: ${name} is not the file it should be`);
      const part = `${path}.${process.pid}`;
      try {
        await writeFile(part, bytes);
        await rename(part, path);
      } finally {
        await rm(part, { force: true });
      }
    }),
  );
}
