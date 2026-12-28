// Use the contracts that came with the desktop runtime, not a newer npm release.
import {
  existsSync,
  readFileSync,
  readdirSync,
  mkdirSync,
  symlinkSync,
  lstatSync,
  unlinkSync,
} from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';
const base = join(homedir(), 'Library/Application Support/Pi/runtime');
const candidates = process.env.PIR_RUNTIME
  ? [process.env.PIR_RUNTIME]
  : existsSync(base)
    ? readdirSync(base).map((id) => join(base, id))
    : [];
const scope = 'pi-roam/node_modules/@earendil-works';
const root = candidates.find((dir) => {
  const manifest = join(dir, scope, 'pi-roam/package.json');
  return existsSync(manifest) && JSON.parse(readFileSync(manifest, 'utf8')).version === '1.10.0';
});
if (!root) throw Error('Set PIR_RUNTIME to the Pi desktop 1.10.0 runtime folder.');
mkdirSync('node_modules/@earendil-works', { recursive: true });
for (const pkg of ['pi-roam', 'pi-durable']) {
  const dest = join('node_modules/@earendil-works', pkg);
  if (lstatSync(dest, { throwIfNoEntry: false })?.isSymbolicLink()) unlinkSync(dest);
  symlinkSync(join(root, scope, pkg), dest, 'dir');
}
