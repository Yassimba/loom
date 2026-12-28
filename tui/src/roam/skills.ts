import {
  arr,
  bool,
  int,
  KindName,
  lit,
  listOf,
  obj,
  oneOf,
  opt,
  PLACED_PATH_PATTERN,
  plugin,
  Server,
  type Static,
  str,
  union,
  until,
  type Watchable,
  WorkspaceId,
} from '@earendil-works/pi-roam/v1';
import { MachineId } from '@earendil-works/pi-roam/v1/environments';
import { defineMentionType, mentionPart } from '@earendil-works/pi-roam/v1/mentions';
import {
  SkillsKind,
  TemplatesKind,
} from '@earendil-works/pi-roam/v1/prompt';
import type { Client, Detail, Draft } from '../types.ts';
import type { FileSubject } from './files.ts';
import { nearestThing, placeOf, read, valueOnce } from './things.ts';

// The lists Roam's composer reads. Roam ships them only as source, so they are written out here, once per version
// Roam has served. Its worker expands mentions and templates, never the client.
const file = { path: str(), source: oneOf('user', 'project') };
const skill = { ...file, name: str(), description: str(), disableModelInvocation: bool() };
const template = { ...file, name: str(), description: str(), argumentHint: opt(str()) };
const list = {
  params: {
    workspace: WorkspaceId,
    machine: MachineId,
    folder: str({ max: 4096, pattern: `^$|${PLACED_PATH_PATTERN}` }),
  },
  hostAddress: () => Server(),
  admission: obj({ kind: KindName, within: oneOf('machine', 'place') }),
} as const;
const prompt = plugin('pi.prompt');

const status = oneOf('reading', 'failed', 'found');
const position = int();
/** Up to Roam 1.10. */
const V1 = {
  skills: prompt.remote('skills-list', {
    ...list,
    version: 1,
    state: {
      status,
      skills: listOf(obj({ position, ...skill })),
      skipped: listOf(obj({ position, ...file })),
    },
  }),
  templates: prompt.remote('templates-list', {
    ...list,
    version: 1,
    state: { status, templates: listOf(obj({ position, ...template })) },
  }),
};

const reading = obj({ kind: lit('reading') });
const failed = obj({ kind: lit('failed') });
const V2 = {
  skills: prompt.remote('skills-list', {
    ...list,
    version: 2,
    state: {
      looked: union([
        reading,
        failed,
        obj({ kind: lit('found'), skills: arr(obj(skill)), skipped: arr(obj(file)) }),
      ]),
    },
  }),
  templates: prompt.remote('templates-list', {
    ...list,
    version: 2,
    state: { looked: union([reading, failed, obj({ kind: lit('found'), templates: arr(obj(template)) })]) },
  }),
};

/** What `newest` answers, or `older` when this Roam serves the version before. */
async function eitherVersion<T>(newest: () => Promise<T>, older: () => Promise<T>) {
  try {
    return await newest();
  } catch (error) {
    if ((error as { code?: string }).code !== 'contract_mismatch') throw error;
    return older();
  }
}

export type Skill = { name: string; description: string };
export type Template = Skill & { argumentHint?: string };

/** Which of the user's and the project's files are switched on where the session is. */
async function switches(c: Client, workspace: WorkspaceId, kind: typeof SkillsKind | typeof TemplatesKind) {
  const thing = await nearestThing(c, workspace, kind.name);
  if (!thing) return { user: false, project: false };
  return read(c, kind.contract as typeof SkillsKind.contract, { workspace, thing }, async (ref) =>
    !ref.user || !ref.project
      ? { user: false, project: false }
      : {
          user: await valueOnce(c, ref.user),
          project: await valueOnce(c, ref.project),
        },
  );
}

/** The rows switched on. Roam lists the project's first, and the first of a name counts. */
function offered<Row extends { name: string; source: 'user' | 'project' }>(
  rows: readonly Row[],
  on: { user: boolean; project: boolean },
  usable: RegExp,
) {
  const byName = new Map<string, Row>();
  for (const row of rows)
    if (on[row.source] && !byName.has(row.name) && usable.test(row.name)) byName.set(row.name, row);
  return [...byName.values()];
}

const unread = (what: string) => Error(`Could not read ${what}`);

async function untilRead(c: Client, now: Watchable<Static<typeof status>>, what: string) {
  if ((await until(now, (value) => value !== 'reading', c.ctx)) === 'failed') throw unread(what);
}

export async function listSkills(c: Client, d: Detail | Draft): Promise<Skill[]> {
  const workspace = placeOf(d);
  if (!d.location) return [];
  const at = { workspace, ...d.location };
  const on = await switches(c, workspace, SkillsKind);
  const rows = await eitherVersion(
    () =>
      read(c, V2.skills, at, async (ref) => {
        const looked = await until(ref.looked, (now) => now.kind !== 'reading', c.ctx);
        if (looked.kind !== 'found') throw unread('skills');
        return looked.skills;
      }),
    () =>
      read(c, V1.skills, at, async (ref) => {
        await untilRead(c, ref.status, 'skills');
        return (await valueOnce(c, ref.skills)).rows;
      }),
  );
  return offered(rows, on, /^[\w.-]{1,200}$/).map(({ name, description }) => ({ name, description }));
}

/** The prompt templates `/name` fills in when a message is sent. */
export async function listTemplates(c: Client, d: Detail | Draft): Promise<Template[]> {
  const workspace = placeOf(d);
  if (!d.location) return [];
  const at = { workspace, ...d.location };
  const on = await switches(c, workspace, TemplatesKind);
  const rows = await eitherVersion(
    () =>
      read(c, V2.templates, at, async (ref) => {
        const looked = await until(ref.looked, (now) => now.kind !== 'reading', c.ctx);
        if (looked.kind !== 'found') throw unread('prompt templates');
        return looked.templates;
      }),
    () =>
      read(c, V1.templates, at, async (ref) => {
        await untilRead(c, ref.status, 'prompt templates');
        return (await valueOnce(c, ref.templates)).rows;
      }),
  );
  return offered(rows, on, /^\S+$/).map(({ name, description, argumentHint }) => ({
    name,
    description,
    ...(argumentHint && { argumentHint }),
  }));
}
const skillMention = defineMentionType('pi.prompt.skill', obj({ name: str({ min: 1, max: 200 }) }));
const fileMention = defineMentionType(
  'pi.files.file',
  obj({ machine: str<MachineId>(), path: str({ min: 1, max: 4096 }) }),
);

/** What `@` may name in a message. */
export type Known = {
  skills: readonly Skill[];
  /** The file or folder at a path as typed, or nothing. */
  file?: (path: string) => Promise<FileSubject | undefined>;
};
/** Pasted code is full of `@`; past this many, the rest is text. Roam takes 100 mentions. */
const LOOKUPS = 100;

/** A message as Roam takes it: words, and a mention for every `@` that names a skill or a file. */
export async function parts(text: string, { skills, file }: Known) {
  const known = new Set(skills.map((s) => s.name));
  if (text.startsWith('/skill:')) {
    const name = text.slice(7).split(/\s/)[0];
    if (!known.has(name)) throw Error(`Unknown skill: ${name}`);
    text = '@' + text.slice(7);
  }
  const result: (string | ReturnType<typeof mentionPart>)[] = [];
  let start = 0,
    lookups = 0;
  for (const match of text.matchAll(/(?<!\S)@(?:"([^"\n]+)"|(\S+))/g)) {
    if (++lookups > LOOKUPS) break;
    const typed = match[0].slice(1);
    // As typed first, then without the punctuation a sentence may put after it.
    const labels = match[1] ? [typed] : [typed, typed.replace(/[.,!?;:)\]]+$/, '')];
    for (const label of new Set(labels)) {
      if (!/[\p{L}\p{N}]/u.test(label)) continue;
      const subject = known.has(label) ? undefined : await file?.(match[1] ?? label);
      if (!known.has(label) && !subject) continue;
      if (match.index > start) result.push(text.slice(start, match.index));
      result.push(
        subject
          ? mentionPart(fileMention, subject, label)
          : mentionPart(skillMention, { name: label }, label),
      );
      start = match.index + 1 + label.length;
      break;
    }
  }
  if (start < text.length) result.push(text.slice(start));
  return result;
}
