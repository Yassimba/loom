import {
  bool,
  int,
  KindName,
  listOf,
  obj,
  oneOf,
  opt,
  PLACED_PATH_PATTERN,
  plugin,
  Server,
  str,
  ThingsList,
  until,
  WorkspaceId,
} from '@earendil-works/pi-roam/v1';
import { MachineId } from '@earendil-works/pi-roam/v1/environments';
import { defineMentionType, mentionPart } from '@earendil-works/pi-roam/v1/mentions';
import {
  SkillsKind,
  TemplatesKind,
} from '../../node_modules/@earendil-works/pi-roam/dist/plugins/prompt/contract.js';
import type { Client, Detail, Draft } from '../types.ts';
import type { FileSubject } from './files.ts';
import { placeOf, read } from './sessions.ts';

// Roam 1.10's composer catalogs; its worker expands mentions and templates, never the client.
const file = { position: int(), path: str(), source: oneOf('user', 'project') };
const catalog = {
  version: 1,
  params: {
    workspace: WorkspaceId,
    machine: MachineId,
    folder: str({ max: 4096, pattern: `^$|${PLACED_PATH_PATTERN}` }),
  },
  hostAddress: () => Server(),
  admission: obj({ kind: KindName, within: oneOf('machine', 'place') }),
} as const;
const status = oneOf('reading', 'failed', 'found');
const prompt = plugin('pi.prompt');
const SkillsList = prompt.remote('skills-list', {
  ...catalog,
  state: {
    status,
    skills: listOf(obj({ ...file, name: str(), description: str(), disableModelInvocation: bool() })),
    skipped: listOf(obj(file)),
  },
});
const TemplatesList = prompt.remote('templates-list', {
  ...catalog,
  state: {
    status,
    templates: listOf(obj({ ...file, name: str(), description: str(), argumentHint: opt(str()) })),
  },
});
export type Skill = { name: string; description: string };
export type Template = Skill & { argumentHint?: string };

/** Which of the user's and the project's files are switched on where the session is. */
async function switches(c: Client, workspace: WorkspaceId, kind: typeof SkillsKind | typeof TemplatesKind) {
  const thing = await read(
    c,
    ThingsList,
    { workspace, kind: kind.name, from: '' },
    async (ref) =>
      (await until(ref.list, () => true, c.ctx)).rows.findLast((r) => r.letIn && !r.hidden)?.thing,
  );
  if (!thing) return { user: false, project: false };
  return read(c, kind.contract as typeof SkillsKind.contract, { workspace, thing }, async (ref) =>
    !ref.user || !ref.project
      ? { user: false, project: false }
      : {
          user: await until(ref.user, () => true, c.ctx),
          project: await until(ref.project, () => true, c.ctx),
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

export async function listSkills(c: Client, d: Detail | Draft): Promise<Skill[]> {
  const workspace = placeOf(d);
  if (!d.location) return [];
  const on = await switches(c, workspace, SkillsKind);
  return read(c, SkillsList, { workspace, ...d.location }, async (ref) => {
    if ((await until(ref.status, (s) => s !== 'reading', c.ctx)) === 'failed')
      throw Error('Could not read skills');
    const { rows } = await until(ref.skills, () => true, c.ctx);
    return offered(rows, on, /^[\w.-]{1,200}$/).map(({ name, description }) => ({ name, description }));
  });
}

/** The prompt templates `/name` fills in when a message is sent. */
export async function listTemplates(c: Client, d: Detail | Draft): Promise<Template[]> {
  const workspace = placeOf(d);
  if (!d.location) return [];
  const on = await switches(c, workspace, TemplatesKind);
  return read(c, TemplatesList, { workspace, ...d.location }, async (ref) => {
    if ((await until(ref.status, (s) => s !== 'reading', c.ctx)) === 'failed')
      throw Error('Could not read prompt templates');
    const { rows } = await until(ref.templates, () => true, c.ctx);
    return offered(rows, on, /^\S+$/).map(({ name, description, argumentHint }) => ({
      name,
      description,
      ...(argumentHint && { argumentHint }),
    }));
  });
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
