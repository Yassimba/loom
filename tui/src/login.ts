import { SettingsManager, showStartupSelector } from './pi.ts';
import { askRoam, discover, logout, useLink } from './roam/auth.ts';
import { type Chosen, chosenPi, choosePi, leavePi } from './roam/radius.ts';
import {
  onTerminal,
  pisOfAccount,
  pisOfRoam,
  type RadiusPi,
  signInToRadius,
  signOutOfRadius,
} from './roam/radius-account.ts';
import { line } from './text.ts';

type Asking = {
  signIn(): Promise<void>;
  select(title: string, rows: string[]): Promise<string | undefined>;
  say(text: string): void;
};
type Choice = { words: string; pi?: RadiusPi & Chosen; only?: boolean };

const NONE = `Found no Pi Roam on another computer.
On that computer, open Pi Roam and turn on Global → Radius → Remote access. Then log in again.`;

export async function choosePlace(asking: Asking, own = false): Promise<Choice | undefined> {
  let others = own ? undefined : await pisOfRoam();
  if (!others) {
    try {
      await asking.signIn();
    } catch (error) {
      if (/^(Login cancelled|The operation was aborted)$/.test((error as Error).message)) return;
      throw error;
    }
    const [all, self] = await Promise.all([pisOfAccount(), askRoam<{ server: string }>('radius-status')]);
    others = all.filter(({ server }) => server !== self?.server);
  }
  const here = await discover().catch(() => undefined);
  const known = chosenPi();
  const rows: Choice[] = [
    ...(here ? [{ words: 'The one on this computer' }] : []),
    ...others.map((pi) => ({
      words: `${line(pi.name)}${pi.sharedBy ? ` · shared by ${line(pi.sharedBy)}` : ''}${pi.online ? '' : ' · offline'}`,
      pi: known?.server === pi.server ? { ...known, ...pi } : pi,
    })),
  ];
  if (!others.length) {
    if (!here) throw Error(NONE);
    asking.say(NONE);
    return { ...rows[0], only: true };
  }
  // `select` returns the text of a row, so every text must be unique.
  for (const [i, row] of rows.entries()) {
    const same = rows.slice(0, i).filter(({ pi }) => pi && pi.name === row.pi?.name).length;
    if (same) row.words += ` (${same + 1})`;
  }
  for (let title = 'Which Pi Roam do you want to use?'; ;) {
    const words = await asking.select(
      title,
      rows.map((row) => row.words),
    );
    const row = rows.find((each) => each.words === words);
    if (!row?.pi || row.pi.online) return row;
    title = `${line(row.pi.name)} is offline. Start Pi Roam on its computer, or choose another.`;
  }
}

export async function useFromNowOn(pi: Chosen | undefined, say: (text: string) => void) {
  const before = chosenPi();
  choosePi(pi);
  if (!before || before.server === pi?.server) return;
  await leavePi(before).catch(() =>
    say(`${line(before.name)} cannot be reached, so Loom is still signed in there. To end that, open it and click your name.`),
  );
}

export async function login({ link, code }: { link?: string; code: boolean }): Promise<boolean> {
  if (link) {
    await useLink(link, await discover());
    await useFromNowOn(undefined, console.log);
    return true;
  }
  if (!process.stdin.isTTY) throw Error('Run loom login in an interactive terminal.');
  const settings = SettingsManager.create(process.cwd());
  const chosen = await choosePlace(
    {
      signIn: () => signInToRadius(onTerminal(code || !!process.env.SSH_CONNECTION)),
      select: (title, rows) =>
        showStartupSelector(
          settings,
          title,
          rows.map((label) => ({ label, value: label })),
        ),
      say: console.log,
    },
    code,
  );
  if (chosen) await useFromNowOn(chosen.pi, console.log);
  return !!chosen;
}

export async function leave() {
  const chosen = chosenPi();
  await useFromNowOn(undefined, console.log);
  await signOutOfRadius().catch(() => {});
  if (!chosen) await logout(await discover());
}
