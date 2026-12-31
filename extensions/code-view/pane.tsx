// The changed files of a chat beside it: the ones to read first on top, and one file's diff at a time.
import { Button, IconButton, Search, SegmentedControl } from "@earendil-works/elanor-react";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import { Files } from "@earendil-works/pi-roam/v1/files";
import type { Location } from "@earendil-works/pi-roam/v1/harness";
import { type ChangedFile, type ChangedFiles, Vcs } from "@earendil-works/pi-roam/v1/vcs";
import { type Command, RefreshIcon, SearchIcon, useCommand, useHeld, useMessages, usePageSlot } from "@earendil-works/pi-roam/v1/web";
import { FileLinks } from "@earendil-works/pi-roam/v1/web/files";
import type { SideCommandsProps, SidePartProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect, useRef, useState } from "react";
import { AllFiles } from "./all-files.tsx";
import { rangeOf, readFiles, SCOPES, type Scope } from "./changes.ts";
import styles from "./code-view.module.css";
import { CommentCount, SendComments, useComments } from "./comments.tsx";
import type { Shown } from "./contract.web.ts";
import { messages } from "./messages.ts";
import { OpenedFile, useOpenFile } from "./opened-file.tsx";
import { ListingSlot, Searching } from "./own.web.ts";
import { Counts, FileName, InFolder, Note, ReadIcon } from "./parts.tsx";
import { codeView } from "./plugin.ts";
import { useReadMarks } from "./read-marks.ts";
import { ORDER_MIN } from "./src/prompts.ts";
import { byImportance, byName, byOrder, folderOf, isMuted, nameOf } from "./src/rank.ts";
import { useHelper } from "./use-helper.ts";
import { NO_FIELDS, useRead, useTurns } from "./use-read.ts";

const NOTHING: ChangedFiles = { files: [], folders: [], cut: false };

export const GoToFile: Command = { id: codeView.id("go-to-file"), title: messages.message("goToFile"), icon: SearchIcon, keys: ["mod+o"] };

export function PaneCommands({ session, open }: SideCommandsProps<Shown | undefined>) {
  const [, setSearching] = usePageSlot(Searching, session);
  useCommand(GoToFile, () => {
    open();
    setSearching(true);
  });
  return null;
}

/** Pi has none. */
const SortIcon = () => (
  <svg aria-hidden="true" fill="currentColor" height="1em" viewBox="0 0 24 24" width="1em">
    <path d="M3 18h6v-2H3zM3 6v2h18V6zm0 7h12v-2H3z" />
  </svg>
);

type PaneProps = SidePartProps<Shown | undefined>;

export const Pane = (props: PaneProps) => (
  <InFolder conversation={props.conversation} session={props.session}>
    {(at) => (
      <FileLinks session={props.session}>
        <ChangedFilesPane {...props} at={at} key={`${at.machine} ${at.folder}`} />
      </FileLinks>
    )}
  </InFolder>
);

function ChangedFilesPane({ session, conversation, route, at }: PaneProps & { readonly at: Location }) {
  const { t } = useMessages(messages);
  const vcs = useHeld(Vcs, { session }, NO_FIELDS);
  const { turns, isBusy } = useTurns(session, conversation);
  const [refreshes, setRefreshes] = useState(0);
  const reads = turns + refreshes;
  const { value: read, error: stackError } = useRead(vcs, `${reads}`, (review, ctx) => review.stack({ at }, ctx));
  const stack = read?.kind === "repository" ? read.stack : undefined;
  const root = stack?.root ?? at.folder;
  const scopes = stack ? SCOPES.filter((each) => rangeOf(stack, each)) : [];
  const scope = scopes.find((each) => each === route.value?.scope) ?? scopes[0];
  const range = stack && scope && rangeOf(stack, scope);
  /** Large new folders whose files are listed. */
  const [opened, setOpened] = useState<readonly string[]>([]);
  const { value: listed, error: listError } = useRead(vcs, range && JSON.stringify([range, reads, opened]), async (review, ctx) => ({
    range,
    changed: range && (await readFiles(review, at, range, opened, ctx)),
  }));
  const path = route.value?.path;
  // The list of the other scope stays until this one is there. Its diffs would be of the wrong range.
  const isCurrent = listed?.range?.from === range?.from && listed?.range?.to === range?.to;
  const { files, folders, cut } = (isCurrent && listed?.changed) || NOTHING;
  const isLoading = !read || (range !== undefined && !isCurrent);
  const error = stackError ?? (range && listError);
  const around = folders.find((folder) => path?.startsWith(`${folder.path}/`) && !opened.includes(folder.path));
  if (around) setOpened([...opened, around.path]);

  const [query, setQuery] = useState("");
  const search = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLElement>(null);
  const [isSearching, setSearching] = usePageSlot(Searching, session);
  useEffect(() => {
    if (!isSearching) return;
    // Where there is room for one of the two, the list takes the place of the diff.
    if (route.value?.path !== undefined) return route.go({ scope: route.value.scope });
    search.current?.focus();
    search.current?.select();
    setSearching(false);
  });

  const wanted = query.trim().toLowerCase();
  const matches = files.filter((file) => file.path.toLowerCase().includes(wanted));
  const [listing, setListing] = usePageSlot(ListingSlot, session);
  const inUse = scope && listing.orders[scope];
  const helper = useHelper(session);
  // The agent orders the files once it is done: while it works the change is not finished.
  const canOrder = helper !== undefined && range !== undefined && isCurrent && files.length >= ORDER_MIN && !isBusy;
  const { value: made } = useRead(vcs, canOrder ? JSON.stringify([range, reads]) : undefined, async (_source, ctx) => {
    return { scope, order: helper && range && (await helper.order({ conversation, range }, ctx)).order };
  });
  const offered = made?.scope === scope && JSON.stringify(made?.order) !== JSON.stringify(inUse) ? made?.order : undefined;
  const order = listing.byName ? undefined : inUse;
  // An order can jump between folders, so its files stand in one list, each with its folder.
  const groups = order ? [{ folder: undefined, files: byOrder(matches, order) }] : listing.byName ? byName(matches) : byImportance(matches);
  const sorted = groups.flatMap((group) => group.files);
  const sort = () => {
    if (offered && scope) setListing({ byName: false, orders: { ...listing.orders, [scope]: offered } });
    else setListing({ ...listing, byName: !listing.byName });
  };
  const sortLabel = t(offered ? "showNewOrder" : listing.byName ? "sortByOrder" : "sortByName");
  const file = files.find((each) => each.path === path);
  const show = (next: ChangedFile | undefined) => scope && next && route.go({ scope, path: next.path });
  const marks = useReadMarks({ session, at, scope, range: isCurrent ? range : undefined, files, reads });
  const comments = useComments(session, at, root);
  const openOther = useOpenFile(at, root);
  const markRead = (each: ChangedFile, patch: string) => {
    marks.toggle(each, patch);
    if (marks.isRead(each)) return;
    // On to the next one that is not read, and from the last one to those skipped before.
    const place = sorted.indexOf(each);
    show([...sorted.slice(place + 1), ...sorted.slice(0, place)].find((other) => !marks.isRead(other)));
  };
  const step = (by: number) => sorted[sorted.findIndex((each) => each.path === path) + by];

  return (
    <div className={styles.pane} data-code-view-pane="" data-reading={path !== undefined || undefined}>
      <div className={styles.list}>
        <div className={styles.head}>
          <Search
            aria-label={t("find")}
            density="compact"
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") list.current?.querySelector<HTMLElement>("li button")?.click();
            }}
            placeholder={t("find")}
            ref={search}
            rootClassName={styles.search ?? ""}
            value={query}
          />
          <IconButton aria-label={sortLabel} className={styles.sort} data-new={offered && ""} hierarchy="tertiary" onClick={sort} title={sortLabel}>
            <SortIcon />
          </IconButton>
          <IconButton aria-label={t("refresh")} hierarchy="tertiary" onClick={() => setRefreshes(refreshes + 1)} title={t("refresh")}>
            <RefreshIcon />
          </IconButton>
        </div>
        {(scopes.length > 1 && scope) || files.length > 0 ? (
          <div className={styles.scopes}>
            {scopes.length > 1 && scope ? (
              <SegmentedControl.Root
                aria-label={t("whatToShow")}
                onValueChange={([next]: readonly string[]) => next && route.go({ scope: next as Scope })}
                value={[scope]}
              >
                {scopes.map((each) => (
                  <SegmentedControl.Item key={each} value={each}>
                    {t(each)}
                  </SegmentedControl.Item>
                ))}
              </SegmentedControl.Root>
            ) : null}
            {files.length > 0 ? <small role="status">{t("readCount", marks.count, files.length)}</small> : null}
          </div>
        ) : null}
        <nav aria-label={t("title")} className={styles.files} ref={list}>
          {error !== undefined ? (
            <>
              <Note>{error}</Note>
              <Button hierarchy="secondary" onClick={() => setRefreshes(refreshes + 1)}>
                {t("tryAgain")}
              </Button>
            </>
          ) : isLoading ? (
            <Note>{t("loading")}</Note>
          ) : wanted ? null : !stack ? (
            <Note>{t("noRepository")}</Note>
          ) : files.length + folders.length === 0 ? (
            <Note>{t("noChanges")}</Note>
          ) : null}
          {groups.map((group) => (
            <section key={group.folder ?? "ordered"}>
              {group.folder === undefined ? null : <h3>{group.folder || t("root")}</h3>}
              <ul>
                {group.files.map((each) => (
                  <li className={styles.row} data-read={marks.isRead(each) || undefined} key={each.path}>
                    <button
                      aria-current={each.path === path || undefined}
                      className={styles.file}
                      data-muted={isMuted(each, order) || undefined}
                      onClick={() => show(each)}
                      title={each.path}
                      type="button"
                    >
                      <span className={styles.name} data-status={each.status}>
                        {nameOf(each.path)}
                        {group.folder === undefined ? <small> {folderOf(each.path)}</small> : null}
                      </span>
                      {each.status === "modified" ? null : <small>{t(each.status)}</small>}
                      <CommentCount count={comments.threads.get(each.path)?.length ?? 0} />
                      <Counts file={each} />
                    </button>
                    <IconButton
                      aria-label={t("readOf", each.path)}
                      aria-pressed={marks.isRead(each)}
                      hierarchy="tertiary"
                      onClick={() => marks.toggle(each)}
                      title={t("readOf", each.path)}
                    >
                      <ReadIcon isRead={marks.isRead(each)} />
                    </IconButton>
                  </li>
                ))}
              </ul>
            </section>
          ))}
          {wanted
            ? null
            : folders.map((folder) => (
                <section key={folder.path}>
                  <h3>{folder.path}</h3>
                  <button className={styles.file} data-muted="" onClick={() => setOpened([...opened, folder.path])} type="button">
                    <span className={styles.name}>{t("showFolder", folder.files)}</span>
                  </button>
                </section>
              ))}
          {cut ? <Note>{t("onlyFirst")}</Note> : null}
          {stack?.cut && scope === "branch" ? <Note>{t("onlyNewest")}</Note> : null}
          {wanted && !isLoading ? (
            <OtherFiles at={at} changed={files} hasMatch={matches.length > 0} query={query.trim()} root={root} session={session} />
          ) : null}
          {wanted || !stack ? null : (
            <AllFiles
              conversation={conversation}
              current={path}
              onOpen={(other) => {
                const changed = files.find((each) => each.path === other);
                if (changed) show(changed);
                else openOther(other);
              }}
              reads={reads}
              session={session}
            />
          )}
        </nav>
        {path === undefined ? <SendComments comments={comments} /> : null}
      </div>
      <div className={styles.reading}>
        {path === undefined ? (
          <div className={styles.empty}>{files.length > 0 ? <Note>{t("pickFile")}</Note> : null}</div>
        ) : (
          <OpenedFile
            at={at}
            canEdit={scope === "uncommitted"}
            comments={comments}
            conversation={conversation}
            file={file}
            isRead={file !== undefined && marks.isRead(file)}
            key={`${scope} ${path}`}
            missing={error ?? (isLoading || around ? t("loading") : t("unchanged", path))}
            onBack={() => scope && route.go({ scope })}
            onNext={file && step(1) && (() => show(step(1)))}
            onPrevious={step(-1) && (() => show(step(-1)))}
            onRead={(patch) => file && markRead(file, patch)}
            onSaved={() => setRefreshes((count) => count + 1)}
            path={path}
            range={range}
            reads={reads}
            root={root}
            session={session}
          />
        )}
      </div>
    </div>
  );
}

type OtherFilesProps = {
  readonly session: SessionId;
  readonly at: Location;
  readonly root: string;
  readonly query: string;
  readonly changed: readonly ChangedFile[];
  readonly hasMatch: boolean;
};

/** The files that did not change, found by Pi's own search. */
function OtherFiles({ session, at, root, query, changed, hasMatch }: OtherFilesProps) {
  const { t } = useMessages(messages);
  const open = useOpenFile(at, root);
  const files = useHeld(Files, { workspace: session, machine: at.machine }, NO_FIELDS);
  const { value: found, error } = useRead(files, query, (source, ctx) => source.search({ folder: root, query }, ctx));
  if (error !== undefined) return <Note>{error}</Note>;
  const others = found?.files.filter(({ path, kind }) => kind === "file" && !changed.some((file) => file.path === path)) ?? [];
  if (found && others.length === 0) return hasMatch ? null : <Note>{t("noMatch")}</Note>;
  return (
    <section>
      <h3>{t("inProject")}</h3>
      <ul>
        {others.map(({ path }) => (
          <li key={path}>
            <button className={styles.file} onClick={() => open(path)} title={path} type="button">
              <FileName path={path} />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
