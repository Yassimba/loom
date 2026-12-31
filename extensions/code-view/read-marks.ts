// Which files someone has read. A file whose change is another one since is unread again.
import type { SessionId } from "@earendil-works/pi-roam/v1";
import type { Location } from "@earendil-works/pi-roam/v1/harness";
import { type ChangedFile, Vcs, type VcsRange } from "@earendil-works/pi-roam/v1/vcs";
import { useAction, useHeld, usePageSlot } from "@earendil-works/pi-roam/v1/web";
import { readPatch, type Scope } from "./changes.ts";
import { ReadSlot } from "./own.web.ts";
import { fingerprintOf } from "./src/rows.ts";
import { NO_FIELDS, useRead } from "./use-read.ts";

const PATCHES_AT_ONCE = 8;

type Changes = {
  readonly session: SessionId;
  readonly at: Location;
  readonly scope: Scope | undefined;
  readonly range: VcsRange | undefined;
  readonly files: readonly ChangedFile[];
  readonly reads: number;
};

export function useReadMarks({ session, at, scope, range, files, reads }: Changes) {
  const [marks, setMarks] = usePageSlot(ReadSlot, session);
  const vcs = useHeld(Vcs, { session }, NO_FIELDS);
  const action = useAction();
  const keyOf = ({ path }: ChangedFile) => `${scope} ${path}`;
  const marked = files.filter((file) => marks[keyOf(file)] !== undefined);
  // Each time the agent is done: did it change what was read?
  useRead(vcs, range && marked.length > 0 ? JSON.stringify([range, reads]) : undefined, async (review, ctx) => {
    if (!range) return;
    const stale: string[] = [];
    const check = async (file: ChangedFile) => {
      const { text } = await readPatch(review, at, range, file, ctx);
      if (marks[keyOf(file)] !== fingerprintOf(text)) stale.push(keyOf(file));
    };
    for (let from = 0; from < marked.length; from += PATCHES_AT_ONCE) await Promise.all(marked.slice(from, from + PATCHES_AT_ONCE).map(check));
    if (stale.length > 0) setMarks((now) => without(now, stale));
  });
  return {
    count: marked.length,
    isRead: (file: ChangedFile) => marks[keyOf(file)] !== undefined,
    /** `patch`: what someone saw of it, when it is open. */
    toggle: (file: ChangedFile, patch?: string) => {
      const key = keyOf(file);
      if (marks[key] !== undefined) return setMarks((now) => without(now, [key]));
      if (patch !== undefined) return setMarks((now) => ({ ...now, [key]: fingerprintOf(patch) }));
      void action.overlap(async (ctx) => {
        if (vcs.kind !== "ready" || !range) return;
        const { text } = await readPatch(vcs.held.plain, at, range, file, ctx);
        setMarks((now) => ({ ...now, [key]: fingerprintOf(text) }));
      });
    },
  };
}

const without = (marks: Readonly<Record<string, string>>, keys: readonly string[]) =>
  Object.fromEntries(Object.entries(marks).filter(([key]) => !keys.includes(key)));
