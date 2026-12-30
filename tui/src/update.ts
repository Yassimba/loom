import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  cleanupWindowsSelfUpdateQuarantine,
  comparePackageVersions,
  detectInstallMethod,
  fetchWithRetry,
  formatVersionCheckError,
  getSelfUpdateCommand,
  getSelfUpdateUnavailableInstruction,
  quarantineWindowsNativeDependencies,
  SettingsManager,
  spawnProcess,
  waitForChildProcess,
} from './pi.ts';

const NAME = '@yassimba/loom-tui';
const CHECKOUT = '0.0.0';

export const version = (): string =>
  JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;

async function newerVersion(current: string, signal?: AbortSignal): Promise<string | undefined> {
  const response = await fetchWithRetry(
    `https://registry.npmjs.org/${NAME}/latest`,
    { signal },
    { timeoutMs: 10_000 },
  );
  if (!response.ok) throw Error(`npm answered with HTTP ${response.status}`);
  const latest = String((await response.json()).version);
  const order = comparePackageVersions(latest, current);
  if (order === undefined) throw Error('npm answered without a version');
  return order > 0 ? latest : undefined;
}

export async function checkForUpdate(signal: AbortSignal, current = version()): Promise<string | undefined> {
  if (process.env.PI_OFFLINE || process.env.PI_SKIP_VERSION_CHECK || current === CHECKOUT) return;
  return newerVersion(current, signal).catch(() => undefined);
}

export async function update() {
  const current = version();
  const latest = await newerVersion(current).catch((error) => {
    throw Error(`Cannot find the newest Loom version: ${formatVersionCheckError(error)}`);
  });
  if (!latest) return console.log(`loom is already up to date (v${current})`);
  const target = { packageName: NAME, installSpec: `${NAME}@${latest}` };
  const { npmCommand } = SettingsManager.create(process.cwd()).getGlobalSettings();
  // Pi updates the package in this folder. Without this it would replace Pi instead of Loom.
  const here = fileURLToPath(new URL('..', import.meta.url));
  process.env.PI_PACKAGE_DIR = here;
  const method = detectInstallMethod();
  if (process.platform === 'win32' && method !== 'npm' && method !== 'pnpm')
    throw Error(
      `On Windows, Loom updates only npm and pnpm installs. This one is ${method}. Update it the way you installed it.`,
    );
  const command = getSelfUpdateCommand(NAME, npmCommand, target);
  if (!command)
    throw Error(
      `Cannot update this installation.\n${getSelfUpdateUnavailableInstruction(NAME, npmCommand, target)}`,
    );
  if (process.platform === 'win32' && method === 'npm') {
    // Windows can't replace files in use, so move them out of the way.
    cleanupWindowsSelfUpdateQuarantine(here);
    quarantineWindowsNativeDependencies(here);
  }
  console.log(`Updating loom with ${command.display}...`);
  const code = await waitForChildProcess(spawnProcess(command.command, command.args, { stdio: 'inherit' }));
  if (code !== 0)
    throw Error(`The update failed. Try to run this command yourself: ${command.display}`);
  console.log(`Updated loom from ${current} to ${latest}`);
}
