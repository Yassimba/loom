import { foldName } from "@earendil-works/pi-roam/v1";

export const TYPED_MAX = 100;
const AT = /(?<![\p{L}\p{N}_@/.-])@(?=[\p{L}\p{N}])/gu;
/** What can't follow a name: `@anna-lib`, `@anna/lib` and `@anna.dev` are no people. */
const LONGER = /^(?:[\p{L}\p{N}_/]|[-.][\p{L}\p{N}])/u;

/** The text after each `@` that someone typed, and where that `@` is. Skips quoted lines. */
export function afterAts(text: string): { at: number; typed: string }[] {
  const own = text.replace(/^[^\S\n]*>.*$/gm, (line) => " ".repeat(line.length));
  return Array.from(own.matchAll(AT), ({ index }) => ({ at: index, typed: own.slice(index + 1, index + 1 + TYPED_MAX).toWellFormed() })).slice(0, TYPED_MAX);
}

/** Pi only makes a mention of a name picked from its list or typed exactly. This also finds `@anna` for Anna Smith, if she is the only Anna. */
export function namedBy<T extends { name: string }>(typed: string, all: readonly T[]): T | undefined {
  return match(typed, all)?.who;
}

function match<T extends { name: string }>(typed: string, all: readonly T[]) {
  const text = foldName(typed);
  const names = all.map((who) => ({ who, name: foldName(who.name.trim()) })).filter(({ name }) => name);
  const starts = ({ name }: { name: string }) => text.startsWith(name) && !LONGER.test(text.slice(name.length));
  const full = names.filter(starts).sort((a, b) => b.name.length - a.name.length);
  const firstNames = names.map(({ who, name }) => ({ who, name: name.split(/\s/)[0] ?? name }));
  const found = full.length ? full.filter(({ name }) => name === full[0]?.name) : firstNames.filter(starts);
  return found.length === 1 ? found[0] : undefined;
}

export type Finished<T> = { who: T; start: number; nameEnd: number; typedEnd: number };

/** The first typed name that is complete: what follows can't be the rest of a longer name. `typedEnd` is where that became clear. */
export function finishedName<T extends { name: string }>(text: string, all: readonly T[]): Finished<T> | undefined {
  for (const { at, typed } of afterAts(text)) {
    const found = match(typed, all);
    if (!found) continue;
    const letters = [...typed];
    const lengths = letters.map((_, count) => letters.slice(0, count + 1).join("").length);
    const nameLength = lengths.findLast((length) => foldName(typed.slice(0, length)) === found.name);
    const typedLength = lengths.find((length) => !all.some(({ name }) => foldName(name.trim()).startsWith(foldName(typed.slice(0, length)))));
    if (!nameLength || !typedLength || !/^[\s,;:!?)]/.test(typed.slice(nameLength))) continue;
    return { who: found.who, start: at, nameEnd: at + 1 + nameLength, typedEnd: at + 1 + Math.max(typedLength, nameLength) };
  }
  return undefined;
}
