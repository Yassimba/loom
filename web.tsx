import { IconButton, type IconButtonProps, Search, Tooltip } from "@earendil-works/elanor-react";
import {
  appendedPath,
  type Context,
  defineFacet,
  fromHome,
  idOf,
  lastName,
  PI_WORKSPACE,
  parentPath,
  type SessionId,
  Translations,
  type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { Files } from "@earendil-works/pi-roam/v1/files";
import { rankLabel } from "@earendil-works/pi-roam/v1/mentions";
import { InstructionsKind } from "@earendil-works/pi-roam/v1/prompt";
import {
  ActionRow,
  ArrowBackIcon,
  CheckIcon,
  ChoiceRow,
  CloseIcon,
  Components,
  componentOf,
  ErrorLine,
  FolderIcon,
  FolderOpenIcon,
  type Held,
  PickerShell,
  RowHeading,
  RowList,
  RowNote,
  useAction,
  useComponent,
  useHeld,
  useRolePlaces,
  useThing,
  useThings,
  useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { FolderPicker } from "@earendil-works/pi-roam/v1/web/files";
import { type SessionLocation, useConversationLocation, useNearestDefaults } from "@earendil-works/pi-roam/v1/web/sessions";
import { ComposerFooterView, type ComposerFooterViewProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { type ComponentProps, isValidElement, type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { translations as budgetTexts, showBudget } from "./extensions/autocompact/web.tsx";
import { showTags } from "./extensions/person-tags/web.tsx";
import { FOLDERS_NAME, formatFolders, PROJECT_FOLDERS_NAME, parseFolders } from "./extensions/pi-add-dir/src/session-folders.ts";
import { splitChat, translations as splitTexts } from "./extensions/split-chat/roam.tsx";
import styles from "./web.module.css";

export default defineFacet((host, self) => {
  self.contribute(Components, [componentOf(ComposerFooterView, Footer, { replaces: true })]);
  // Pi takes one list of texts from a plugin.
  self.contribute(Translations, [...budgetTexts, ...splitTexts]);
  showBudget(self);
  splitChat(self);
  showTags(host, self);
});
type Where = ComponentProps<typeof SessionLocation>;
/** Pi's own footer, with the session's folders beside the icon of where it works. */
function Footer({ BuiltIn, ...parts }: ComposerFooterViewProps) {
  const { location } = parts;
  // Pi tells a footer its session only through the location it hands over.
  const where = isValidElement<Partial<Where>>(location) ? location.props : undefined;
  const folders = where?.session && <SessionFolders key={where.session} session={where.session} conversation={where.conversation} />;
  return (
    <BuiltIn
      {...parts}
      BuiltIn={BuiltIn}
      location={
        <>
          {folders}
          {location}
        </>
      }
    />
  );
}
const read = ["text"] as const;
const homeRead = ["home"] as const;
const info = ["info"] as const;
const containers = { containers: true } as const;
/** The folders kept in the instructions named `name` of `workspace`, and the way to change them, if this person may. */
function useFolders(workspace: WorkspaceId, name: string) {
  const list = useThings(workspace, { kind: InstructionsKind, from: "here" });
  const row = list.kind === "ready" ? list.rows.find((r) => r.name === name) : undefined;
  const instructions = useThing(InstructionsKind, workspace, row ? idOf(InstructionsKind, row) : undefined, read);
  const place = useWorkspace(workspace, info);
  const make = place.kind === "ready" ? place.held.can.make : undefined;
  const edit = instructions.kind === "ready" ? instructions.held.can.edit : undefined;
  // Adding the first folder makes the row, whose text then loads.
  const saving = row !== undefined && instructions.kind === "loading";
  const known = list.kind === "ready" && (!row || saving || instructions.kind === "ready");
  const save = row
    ? edit && ((text: string, ctx: Context) => edit.set({ text }, ctx))
    : make && ((text: string, ctx: Context) => make.makeThing({ kind: InstructionsKind.name, name, input: { text } }, ctx));
  return {
    info: place.kind === "ready" ? place.held.data.info : undefined,
    loading: list.kind === "loading" || place.kind === "loading",
    saving,
    paths: known ? parseFolders(instructions.kind === "ready" ? instructions.held.data.text : "") : undefined,
    save: known ? save : undefined,
  };
}
/** Who gets a folder: this session, or every session of its project. */
type Scope = { label: string; tag: string; paths: string[]; save: ReturnType<typeof useFolders>["save"] };
function SessionFolders({ session, conversation }: Pick<Where, "session" | "conversation">) {
  const location = useConversationLocation(session, conversation);
  const at = location.kind === "ready" ? location.chosen : null;
  const machine = at?.machine;
  const own = useFolders(session, FOLDERS_NAME);
  const parent = own.info?.parent ?? undefined;
  const above = useFolders(parent ?? session, PROJECT_FOLDERS_NAME);
  const hold = useHeld(Files, machine ? { workspace: session, machine } : undefined, homeRead);
  const files = hold.kind === "ready" ? hold.held.plain : undefined;
  const home = hold.kind === "ready" ? hold.held.data.home : undefined;
  const root = home?.kind === "found" ? home.home : undefined;
  const action = useAction();
  // Without the project, the panel would add to the session unasked.
  if (!machine || !own.paths || own.loading || above.loading) return null;
  const scopes: Scope[] = [{ label: "This session", tag: "This session", paths: own.paths, save: own.save }];
  if (parent && above.info?.kind === Project.name && above.paths)
    scopes.push({ label: `Every session in ${above.info.name}`, tag: "Every session", paths: above.paths, save: above.save });
  const paths = [...new Set(scopes.flatMap((scope) => scope.paths))];
  // Stay mounted while a change comes back, or the open picker closes.
  if (!paths.length && !own.saving && !above.saving && !scopes.some((scope) => scope.save)) return null;
  const blocked = !files || action.pending || own.saving || above.saving;
  // Lives here, not in the picker: reopening it while a change is out must not start a second one from old paths.
  async function change(scope: Scope, path: string, remove = false) {
    if (blocked || !files) return false;
    const result = await action.run(async (ctx) => {
      if (remove) return void (await scope.save?.(formatFolders(scope.paths.filter((p) => p !== path)), ctx));
      const placed = await files.folder({ path }, ctx);
      await scope.save?.(formatFolders([...new Set([...scope.paths, placed])]), ctx);
      // The project's folders reach this session too.
      const [mine] = scopes;
      if (mine && scope !== mine && mine.paths.includes(placed)) await mine.save?.(formatFolders(mine.paths.filter((p) => p !== placed)), ctx);
    });
    return result.kind === "done";
  }
  return (
    <PickerShell title="Added folders" trigger={<FoldersButton paths={paths} />}>
      {() => (
        <FolderChoices
          session={session}
          machine={machine}
          folder={at?.folder}
          files={files}
          root={root}
          scopes={scopes}
          blocked={blocked}
          error={action.error}
          change={change}
          // The next call clears the last error.
          forgetError={() => void action.run(() => {})}
        />
      )}
    </PickerShell>
  );
}
/** Looks like Pi's location icon beside it. `rest` is what the picker hands its trigger. */
function FoldersButton({ paths, ...rest }: { paths: string[] } & Omit<IconButtonProps, "children">) {
  const count = paths.length;
  return (
    <Tooltip.Root>
      <Tooltip.Trigger
        render={
          <IconButton {...rest} aria-label={count ? `Added folders, ${count}` : "Add projects or folders"} className={styles.folders} hierarchy="tertiary" />
        }
      >
        <FolderIcon />
        {count > 0 && <span>{count}</span>}
      </Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Positioner>
          <Tooltip.Popup className={styles.tip}>{paths.join("\n") || "Add projects or folders"}</Tooltip.Popup>
        </Tooltip.Positioner>
      </Tooltip.Portal>
    </Tooltip.Root>
  );
}
/** Finds the folder a project's sessions start in. Pi keeps it in the project's session defaults. */
function ProjectFolder({
  project,
  machine,
  onFolder,
}: {
  project: WorkspaceId;
  machine: MachineId;
  onFolder: (project: WorkspaceId, folder: string | undefined) => void;
}) {
  const nearest = useNearestDefaults(project);
  const start = nearest.kind === "ready" && nearest.home === project ? nearest.defaults?.location : undefined;
  const folder = start?.kind === "folder" && start.location.machine === machine ? start.location.folder : undefined;
  useEffect(() => onFolder(project, folder), [project, folder, onFolder]);
  return null;
}
/** What takes the panel's place for one step, with the way back. */
function Step({ title, path, onBack, children }: { title: string; path?: string; onBack: () => void; children: ReactNode }) {
  return (
    <>
      <div className={styles.head}>
        <IconButton aria-label="Back" hierarchy="tertiary" onClick={onBack}>
          <ArrowBackIcon />
        </IconButton>
        <h3 title={path}>{title}</h3>
      </div>
      {children}
    </>
  );
}
function FolderChoices({
  session,
  machine,
  folder,
  files,
  root,
  scopes,
  blocked,
  error,
  change,
  forgetError,
}: {
  session: SessionId;
  machine: MachineId;
  folder: string | undefined;
  files: Held<typeof Files>["plain"] | undefined;
  root: string | undefined;
  scopes: Scope[];
  blocked: boolean;
  error: string | undefined;
  change: (scope: Scope, path: string, remove?: boolean) => Promise<boolean>;
  forgetError: () => void;
}) {
  const search = useAction();
  const Picker = useComponent(FolderPicker);
  const [browse, setBrowse] = useState(false);
  const [asking, setAsking] = useState<string>();
  const panel = useRef<HTMLDivElement>(null);
  const stepped = useRef(false);
  // The pressed control is gone: keep the keyboard in the panel, on the first answer or back in the search.
  useEffect(() => {
    if (asking === undefined && !browse && !stepped.current) return;
    stepped.current = asking !== undefined || browse;
    const find = (selector: string) => panel.current?.querySelector<HTMLElement>(selector);
    (stepped.current ? (find("li button:not(:disabled)") ?? find("button")) : find("input"))?.focus();
  }, [asking, browse]);
  const paths = scopes.flatMap((scope) => scope.paths);
  // A folder of this session can still go to the whole project.
  const open = (path: string) => scopes.filter((scope, i) => scope.save && !scopes.slice(i).some((wider) => wider.paths.includes(path)));
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<string[]>([]);
  const [folders, setFolders] = useState<Record<WorkspaceId, string | undefined>>({});
  const places = useRolePlaces(PI_WORKSPACE, containers);
  const projects = places.kind === "ready" ? places.rows.filter((place) => place.kind === Project.name) : [];
  const onFolder = useCallback((project: WorkspaceId, path: string | undefined) => setFolders((known) => ({ ...known, [project]: path })), []);
  const q = query.trim();
  const pathLike = /^(?:[./~]|[A-Za-z]:[\\/])/.test(q);
  const overlap = search.overlap;
  useEffect(() => {
    setResults([]);
    if (!files || !root || !q || pathLike) return;
    let current = true;
    const timer = setTimeout(
      () =>
        void overlap(async (ctx) => {
          const found = await Promise.allSettled(
            [appendedPath(root, "Projects") ?? root, root].map(async (folder) => {
              const result = await files.search({ folder, query: q, only: "folders" }, ctx);
              return result.files.flatMap((f) => appendedPath(folder, f.path) ?? []);
            }),
          );
          if (current) setResults([...new Set(found.flatMap((r) => (r.status === "fulfilled" ? r.value : [])))].slice(0, 20));
        }),
      220,
    );
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [files, root, q, pathLike, overlap]);
  const typed = q.startsWith("~/") && root ? root + q.slice(1) : q.startsWith(".") && folder ? `${folder}/${q}` : q;
  const matching = pathLike
    ? []
    : projects
        .flatMap(({ workspace, name }) => {
          const path = folders[workspace];
          const score = path === undefined || path === folder || (!q && paths.includes(path)) ? 0 : !q || results.includes(path) ? 50 : rankLabel(q, name);
          // 50 is a match on part of the name; less is letters merely in order.
          return path !== undefined && score >= 50 ? [{ key: workspace, name, path, score }] : [];
        })
        .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
  const found = results
    .filter((path) => path !== folder && !matching.some((project) => project.path === path))
    .map((path) => ({ key: path, name: lastName(path) || path, path }));
  const choices = [...matching, ...found];
  const first = choices.find(({ path }) => open(path).length);
  const short = (path: string) => (root && fromHome(path, root)) || path;
  // A name says enough, unless two folders share it or a search finds folders from anywhere.
  const placeOf = ({ name, path }: { name: string; path: string }) =>
    q || choices.some((other) => other.name === name && other.path !== path) ? short(parentPath(path) ?? path) : undefined;
  const added = q ? [] : scopes.flatMap((scope) => scope.paths.map((path) => ({ scope, path })));
  async function add(path: string, scope?: Scope) {
    const [only] = open(path);
    if (!scope && scopes.filter((each) => each.save).length > 1) {
      setBrowse(false);
      return setAsking(path);
    }
    const to = scope ?? only;
    if (!to || !(await change(to, path))) return;
    setQuery("");
    setBrowse(false);
    setAsking(undefined);
  }
  function back() {
    forgetError();
    setAsking(undefined);
  }
  if (asking !== undefined)
    return (
      <div className={styles.panel} ref={panel}>
        <Step title={`Add ${lastName(asking) || asking} for`} path={asking} onBack={back}>
          <RowList>
            {scopes.map((scope) => (
              <ChoiceRow
                key={scope.label}
                Icon={undefined}
                name={scope.label}
                end={scope.paths.includes(asking) ? <CheckIcon /> : undefined}
                disabled={blocked || !open(asking).includes(scope)}
                onChoose={() => void add(asking, scope)}
              />
            ))}
          </RowList>
        </Step>
        <ErrorLine text={error} />
      </div>
    );
  if (browse && Picker)
    return (
      <div className={styles.panel} ref={panel}>
        <Step title="Browse folders" onBack={() => setBrowse(false)}>
          <Picker frame="inline" workspace={session} machine={machine} onClose={() => setBrowse(false)} onPick={(path) => void add(path)} />
        </Step>
        <ErrorLine text={error} />
      </div>
    );
  return (
    <div className={styles.panel} ref={panel}>
      <Search
        aria-label="Find folder"
        placeholder="Search or enter a path"
        endAdornment={
          Picker && (
            <IconButton aria-label="Browse folders" title="Browse folders" hierarchy="tertiary" disabled={blocked} onClick={() => setBrowse(true)}>
              <FolderOpenIcon />
            </IconButton>
          )
        }
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            e.stopPropagation();
            if (pathLike) void add(typed);
            else if (q && first) void add(first.path);
          }
        }}
        value={query}
        maxLength={200}
        onChange={(e) => setQuery(e.currentTarget.value)}
      />
      {projects.map(({ workspace }) => (
        <ProjectFolder key={workspace} project={workspace} machine={machine} onFolder={onFolder} />
      ))}
      {added.length > 0 && (
        <section>
          {choices.length > 0 && <RowHeading>Added</RowHeading>}
          {added.map(({ scope, path }) => (
            <RowNote
              key={`${scope.label} ${path}`}
              end={
                scope.save && (
                  <IconButton
                    aria-label={`Remove ${path} · ${scope.label}`}
                    hierarchy="tertiary"
                    disabled={blocked}
                    onClick={() => void change(scope, path, true)}
                  >
                    <CloseIcon />
                  </IconButton>
                )
              }
            >
              <span className={styles.added} title={path}>
                <span>{paths.some((other) => other !== path && lastName(other) === lastName(path)) ? short(path) : lastName(path) || path}</span>
                {scopes.length > 1 && <small>{scope.tag}</small>}
              </span>
            </RowNote>
          ))}
        </section>
      )}
      {choices.length > 0 && (
        <section>
          {added.length > 0 && <RowHeading>Projects</RowHeading>}
          <RowList>
            {choices.map((choice) => (
              <ChoiceRow
                key={choice.key}
                Icon={undefined}
                name={<span title={choice.path}>{choice.name}</span>}
                end={
                  <>
                    <span className={styles.place}>{placeOf(choice)}</span>
                    {paths.includes(choice.path) && <CheckIcon />}
                  </>
                }
                disabled={blocked || !open(choice.path).length}
                onChoose={() => void add(choice.path)}
              />
            ))}
          </RowList>
        </section>
      )}
      {pathLike && (
        <RowList>
          <ActionRow label={`Add ${short(typed)}`} disabled={blocked} onChoose={() => void add(typed)} />
        </RowList>
      )}
      {q && !pathLike && !choices.length && !search.pending && <RowNote>No folder found</RowNote>}
      <ErrorLine text={error} />
    </div>
  );
}
