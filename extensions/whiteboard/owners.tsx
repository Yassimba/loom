// Whose each session is: a person keeps one color on the board, and yours is always the same.
import type { SessionId } from "@earendil-works/pi-roam/v1";
import { useMe, usePeople } from "@earendil-works/pi-roam/v1/web";
import { type CSSProperties, useCallback, useEffect, useMemo, useState } from "react";
import type { Worked } from "./src/elements.ts";

/** `name` is `undefined` for yourself. */
export type Owner = { readonly name: string | undefined; readonly hue: number };
/** By session. One that you may not see, or that no person made, has none. */
export type Owners = ReadonlyMap<string, Owner>;

const YOURS = 255;
const OTHERS = [45, 155, 305, 200, 350];

/** The owners, and what the board must hold to follow them. */
export function useOwners(items: readonly Worked[]) {
  const [makers, setMakers] = useState<Readonly<Record<string, string>>>({});
  const report = useCallback((session: string, name: string) => setMakers((now) => ({ ...now, [session]: name })), []);
  const me = useMe();
  const mine = me?.kind === "person" ? me.name : undefined;
  const sessions = [...new Set(items.flatMap(({ sessions }) => sessions))];
  const here = sessions.sort().join(" ");
  const owners = useMemo(
    () =>
      colored(
        here.split(" ").flatMap((id) => (makers[id] ? [[id, makers[id]] as const] : [])),
        mine,
      ),
    [here, makers, mine],
  );
  return { owners, follow: sessions.map((session) => <Follow key={session} session={session as SessionId} report={report} />) };
}

function Follow({ session, report }: { readonly session: SessionId; readonly report: (session: string, name: string) => void }) {
  const people = usePeople(session);
  const rows = people.kind === "ready" ? people.rows : [];
  const persons = rows.filter(({ party }) => party.kind === "person");
  // The owner of a Pi has the role from there, also in what they made.
  const maker = persons.find(({ by }) => by.kind === "system" && by.as === "maker") ?? persons.find(({ owner, rowHere }) => owner && rowHere);
  const name = maker?.name;
  useEffect(() => {
    if (name) report(session, name);
  }, [session, name, report]);
  return null;
}

/** Gives each person a color of their own while there are enough. By name: the same person has another id on another Pi. */
function colored(made: readonly (readonly [session: string, name: string])[], mine: string | undefined): Owners {
  const hues = new Map<string, number>(mine === undefined ? [] : [[mine, YOURS]]);
  for (const name of [...new Set(made.map(([, name]) => name))].sort()) {
    if (hues.has(name)) continue;
    const from = numberOf(name) % OTHERS.length;
    const inTurn = [...OTHERS.slice(from), ...OTHERS.slice(0, from)];
    const taken = new Set(hues.values());
    hues.set(name, inTurn.find((hue) => !taken.has(hue)) ?? inTurn[0]!);
  }
  return new Map(made.map(([session, name]) => [session, { name: name === mine ? undefined : name, hue: hues.get(name)! }]));
}

/** The person's color; gray while nobody is known. */
export const colorOf = (owner: Owner | undefined) => ({ "--hue": owner?.hue ?? 0, ...(owner ? {} : { "--chroma": 0 }) }) as CSSProperties;

/** A number that stays the word's own. */
export function numberOf(word: string): number {
  let sum = 0;
  for (const char of word) sum = (sum * 31 + char.charCodeAt(0)) % 360;
  return sum;
}
