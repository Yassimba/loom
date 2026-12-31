import { Markdown } from "@earendil-works/elanor-markdown/react";
import { Button, Dropdown, Field, IconButton, Input, Skeleton, TextArea } from "@earendil-works/elanor-react";
import type { Context, SessionId } from "@earendil-works/pi-roam/v1";
import { CloseIcon, ErrorLine, Menu, MoreHorizIcon, useAction, useLinks, useMessages, usePopup } from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, useEffect, useRef, useState } from "react";
import styles from "./beads.module.css";
import { type Bead, type Detail, TYPES } from "./contract.ts";
import { Clamped, Fold } from "./fold.tsx";
import { messages } from "./messages.ts";
import { nameOf } from "./src/actor.ts";
import type { Doing, Placed } from "./use-beads.ts";
import { takesChats, Workers } from "./workers.tsx";

const PRIORITIES = [0, 1, 2, 3, 4] as const;

export type RowProps = {
  readonly bead: Placed;
  /** Whether what it waited for closed while the page was open. */
  readonly isFreed?: boolean;
  readonly projectName: string | undefined;
  readonly plain: Doing;
  readonly here: SessionId | undefined;
  readonly open: boolean;
  readonly onOpen: (bead: Pick<Bead, "project" | "id">) => void;
};

export type ViewProps = {
  readonly beads: readonly Placed[];
  readonly plain: Doing;
  readonly opened: string | undefined;
  readonly onOpen: RowProps["onOpen"];
  readonly projectNameOf: (bead: Pick<Bead, "project">) => string | undefined;
};

export function BeadRow(props: RowProps) {
  const { bead, projectName, plain, here, open, onOpen, isFreed } = props;
  const starting = useAction();
  return (
    <li {...takesChats(bead)} className={styles.item} data-bead={bead.id} data-freed={isFreed ? "" : undefined} data-open={open ? "" : undefined}>
      <div className={styles.row}>
        <button aria-expanded={open} className={styles.open} onClick={() => onOpen(bead)} title={bead.title} type="button">
          <span className={styles.title}>{bead.title}</span>
        </button>
        {open ? null : (
          <>
            {isFreed ? <Freed /> : null}
            <Workers bead={bead} names="one" />
            {projectName ? <span className={styles.about}>{projectName}</span> : null}
            <span className={styles.end}>
              <Start bead={bead} here={here} plain={plain} starting={starting} />
            </span>
          </>
        )}
      </div>
      {open ? <Opened {...props} starting={starting} /> : null}
      <ErrorLine text={starting.error} />
    </li>
  );
}

export function Freed() {
  const { t } = useMessages(messages);
  return <span className={styles.freed}>{t("nowReady")}</span>;
}

type PanelProps = Omit<RowProps, "here" | "open" | "projectName"> & {
  readonly releasing: boolean;
  readonly onClose: () => void;
};

export function BeadPanel(props: PanelProps) {
  const { bead, onClose } = props;
  const starting = useAction();
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    const opener = document.activeElement;
    heading.current?.focus();
    return () => {
      // The panel is gone, so the focus is on the body, unless the person moved it elsewhere.
      if (document.activeElement === document.body && opener instanceof HTMLElement) opener.focus({ preventScroll: true });
    };
  }, []);
  return (
    <aside
      {...takesChats(bead)}
      aria-label={bead.title}
      className={styles.panel}
      data-bead-panel={bead.id}
      onKeyDown={(event) => {
        // Menus and forms handle Escape themselves. React also sends keys from a menu here, though it is outside the panel.
        const { currentTarget, target } = event;
        const isOwn = target instanceof Element && currentTarget.contains(target) && !target.closest("form");
        if (event.key === "Escape" && !event.defaultPrevented && isOwn) onClose();
      }}
    >
      <div className={styles.panelHead}>
        <h2 className={styles.title} ref={heading} tabIndex={-1}>
          {bead.title}
        </h2>
      </div>
      <Opened {...props} here={undefined} starting={starting} />
      <ErrorLine text={starting.error} />
    </aside>
  );
}

type Linked = Detail["parents"][number];
type Starting = ReturnType<typeof useAction>;
type StartProps = Pick<RowProps, "bead" | "here" | "plain"> & {
  readonly starting: Starting;
};

function useStart({ bead: { project, id }, here, plain, starting }: StartProps) {
  const links = useLinks();
  return (how: "new" | "here" | "resume") =>
    void starting.run(async (ctx) => {
      const { session } = await (how === "resume"
        ? plain.resume({ project, id }, ctx)
        : plain.start({ project, id, session: (how === "here" && here) || null }, ctx));
      if (session !== here) links.open({ kind: "workspace", workspace: session });
    });
}

/** Starts a bead that is ready, or resumes one that stalled. */
function Start(props: StartProps) {
  const { t } = useMessages(messages);
  const start = useStart(props);
  const { group, section } = props.bead;
  const isStalled = section === "stalled";
  if (group !== "ready" && !isStalled) return null;
  return (
    <Button
      density="compact"
      hierarchy="tertiary"
      onClick={() => start(isStalled ? "resume" : "new")}
      pending={props.starting.pending}
      title={t(isStalled ? "resumeAbout" : "startNew")}
    >
      {t(isStalled ? "resume" : "start")}
    </Button>
  );
}

type OpenedProps = Omit<RowProps, "projectName" | "open"> & {
  readonly starting: Starting;
  readonly releasing?: boolean;
  readonly onClose?: () => void;
};

/** The buttons beside the title, and what is below it. The parent places both in its grid. */
function Opened({ bead, plain, here, onOpen, onClose, starting, releasing = false }: OpenedProps) {
  const { project, id, updatedAt, group } = bead;
  const { t } = useMessages(messages);
  const [detail, setDetail] = useState<Detail>();
  const [editing, setEditing] = useState(false);
  const [doing, setDoing] = useState<"comment" | "release" | undefined>(releasing ? "release" : undefined);
  const popup = usePopup();
  const start = useStart({ bead, here, plain, starting });
  const { run: read, error: unread } = useAction();
  const act = useAction();
  useEffect(() => {
    if (editing) return;
    void read(async (ctx) => setDetail(await plain.show({ project, id }, ctx)));
  }, [read, plain, project, id, updatedAt, editing]);
  const one = { project, id };
  const controls = (
    <div className={styles.controls}>
      {editing ? null : <Start bead={bead} here={here} plain={plain} starting={starting} />}
      {editing ? null : (
        <Menu.Root popup={popup}>
          <Menu.Trigger render={<IconButton aria-label={t("more")} density="compact" hierarchy="tertiary" semantic="neutral" type="button" />}>
            <MoreHorizIcon />
          </Menu.Trigger>
          <Menu.Portal>
            <Menu.Positioner align="end" sideOffset={4}>
              <Menu.Popup>
                {group === "ready" && here ? <Menu.Item onClick={() => start("here")}>{t("startHere")}</Menu.Item> : null}
                {group === "done" ? (
                  <Menu.Item onClick={() => void act.run((ctx) => plain.reopen(one, ctx))}>{t("reopen")}</Menu.Item>
                ) : (
                  <>
                    {group === "you" ? null : <Menu.Item onClick={() => setDoing("comment")}>{t("comment")}</Menu.Item>}
                    <Menu.Item disabled={!detail} onClick={() => setEditing(true)}>
                      {t("edit")}
                    </Menu.Item>
                    {bead.assignee === "" && bead.sessions.length === 0 ? null : <Menu.Item onClick={() => setDoing("release")}>{t("release")}</Menu.Item>}
                    <Menu.Item onClick={() => void act.run((ctx) => plain.close(one, ctx))}>{t("close")}</Menu.Item>
                  </>
                )}
                <Menu.Item onClick={() => void act.run(() => navigator.clipboard.writeText(id))}>{t("copyId", id)}</Menu.Item>
              </Menu.Popup>
            </Menu.Positioner>
          </Menu.Portal>
        </Menu.Root>
      )}
      {onClose ? (
        <IconButton aria-label={t("closePanel")} density="compact" hierarchy="tertiary" onClick={onClose} semantic="neutral" type="button">
          <CloseIcon />
        </IconButton>
      ) : null}
    </div>
  );
  if (!detail)
    return (
      <>
        {controls}
        <div className={styles.detail}>
          <ErrorLine text={unread} />
          {unread ? null : <Skeleton loading style={{ blockSize: "3rem" }} />}
        </div>
      </>
    );
  if (editing)
    return (
      <>
        {controls}
        <BeadForm
          acceptance={detail.acceptance}
          description={detail.description}
          onCancel={() => setEditing(false)}
          onSave={async ({ title, description, acceptance, priority }, ctx) => {
            await plain.edit({ project, id, updatedAt: detail.updatedAt, title, description, acceptance, priority }, ctx);
            setDetail(await plain.show({ project, id }, ctx));
            setEditing(false);
          }}
          priority={bead.priority}
          title={bead.title}
        />
      </>
    );
  const say = async (how: "comment" | "answer", text: string, ctx: Context) => {
    await plain[how]({ ...one, text }, ctx);
    setDoing(undefined);
    setDetail(await plain.show(one, ctx));
  };
  const link = (it: Linked) => (
    <button className={styles.link} key={it.id} onClick={() => onOpen({ project, id: it.id })} type="button">
      {it.title}
    </button>
  );
  const parts = detail.children.filter(({ status }) => status !== "closed");
  const closed = detail.children.filter(({ status }) => status === "closed");
  const comments = detail.comments.toSorted((a, b) => a.at.localeCompare(b.at));
  // An agent asks its question in the last comment.
  const question = group === "you" ? comments.pop() : undefined;
  const hasWorkers = group === "working" || (group !== "done" && bead.sessions.length > 0);
  return (
    <>
      {controls}
      <div className={styles.detail}>
        {detail.closeReason === "" ? null : (
          <Clamped>
            <Markdown text={detail.closeReason} />
          </Clamped>
        )}
        {detail.description === "" ? null : detail.closeReason === "" ? (
          <Clamped>
            <Markdown text={detail.description} />
          </Clamped>
        ) : null}
        {question ? (
          <Clamped>
            <Comment {...question} />
          </Clamped>
        ) : null}
        {detail.acceptance === "" ? null : (
          <section>
            <h3 className={styles.part}>{t("fieldAcceptance")}</h3>
            <Clamped>
              <Markdown text={detail.acceptance} />
            </Clamped>
          </section>
        )}
        {parts.length === 0 ? null : (
          <section>
            <h3 className={styles.part}>{t("parts")}</h3>
            <Clamped>
              <div className={styles.links}>{parts.map(link)}</div>
            </Clamped>
          </section>
        )}
        {detail.blockers.length === 0 && detail.unblocks.length === 0 && detail.parents.length === 0 && !hasWorkers ? null : (
          <dl className={styles.facts}>
            {detail.blockers.length === 0 ? null : <Fact name={t("blockers")}>{detail.blockers.map(link)}</Fact>}
            {detail.unblocks.length === 0 ? null : <Fact name={t("unblocks")}>{detail.unblocks.map(link)}</Fact>}
            {detail.parents.length === 0 ? null : <Fact name={t("partOf")}>{detail.parents.map(link)}</Fact>}
            {hasWorkers ? (
              <Fact name={t("worker")}>
                <Workers
                  bead={bead}
                  names="all"
                  onRemove={(session) => void act.run((ctx) => plain.assign({ ...one, session: session as SessionId, on: false }, ctx))}
                />
              </Fact>
            ) : null}
          </dl>
        )}
        <div className={styles.folds}>
          {closed.length === 0 ? null : (
            <Fold count={closed.length} level={3} title={t("closedParts")}>
              <div className={styles.links}>{closed.map(link)}</div>
            </Fold>
          )}
          {(
            [
              ["fieldText", detail.closeReason === "" ? "" : detail.description],
              ["design", detail.design],
              ["notes", detail.notes],
            ] as const
          ).map(([title, words]) =>
            words === "" ? null : (
              <Fold key={title} level={3} title={t(title)}>
                <Markdown text={words} />
              </Fold>
            ),
          )}
          {comments.length === 0 ? null : (
            <Fold count={comments.length} level={3} title={t("comments")}>
              <div className={styles.comments}>
                {comments.map((it) => (
                  <Clamped key={`${it.at}${it.text}`}>
                    <Comment {...it} />
                  </Clamped>
                ))}
              </div>
            </Fold>
          )}
        </div>
        {doing === "release" ? (
          <div className={styles.say}>
            <p className={styles.quiet}>{t("releaseText", bead.sessions.length === 0 ? nameOf(bead.assignee) : t("itsChat"))}</p>
            <div className={styles.actions}>
              <Button
                autoFocus
                density="compact"
                onClick={() =>
                  void act.run(async (ctx) => {
                    await plain.unclaim(one, ctx);
                    setDoing(undefined);
                  })
                }
                pending={act.pending}
              >
                {t("release")}
              </Button>
              <Act onClick={() => setDoing(undefined)}>{t("cancel")}</Act>
            </div>
          </div>
        ) : group === "you" ? (
          <div className={styles.say}>
            {bead.sessions.length === 0 ? <p className={styles.quiet}>{t("noChatToTell")}</p> : null}
            <Say label={t("answer")} onSend={(text, ctx) => say("answer", text, ctx)} />
          </div>
        ) : doing === "comment" ? (
          <Say label={t("comment")} onCancel={() => setDoing(undefined)} onSend={(text, ctx) => say("comment", text, ctx)} />
        ) : null}
        <ErrorLine text={act.error ?? unread} />
      </div>
    </>
  );
}

type SayProps = {
  readonly label: string;
  readonly onSend: (text: string, ctx: Context) => Promise<void>;
  readonly onCancel?: () => void;
};

function Say({ label, onSend, onCancel }: SayProps) {
  const { t } = useMessages(messages);
  const [text, setText] = useState("");
  const sending = useAction();
  return (
    <form
      className={styles.say}
      onKeyDown={(event) => {
        if (event.key === "Escape") onCancel?.();
        if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) event.currentTarget.requestSubmit();
      }}
      onSubmit={(event) => {
        event.preventDefault();
        if (text.trim() === "" || sending.pending) return;
        void sending.run(async (ctx) => {
          await onSend(text.trim(), ctx);
          setText("");
        });
      }}
    >
      <TextArea aria-label={label} autoFocus={onCancel !== undefined} onValueChange={setText} rows={2} value={text} />
      <div className={styles.actions}>
        <Button density="compact" disabled={text.trim() === ""} pending={sending.pending} type="submit">
          {label}
        </Button>
        {onCancel ? <Act onClick={onCancel}>{t("cancel")}</Act> : null}
      </div>
      <ErrorLine text={sending.error} />
    </form>
  );
}

function Comment({ author, text }: Detail["comments"][number]) {
  return (
    <>
      <span className={styles.quiet}>{nameOf(author)}</span>
      <Markdown text={text} />
    </>
  );
}

function Fact({ name, children }: { readonly name: string; readonly children: ReactNode }) {
  return (
    <>
      <dt>{name}</dt>
      <dd className={styles.links}>{children}</dd>
    </>
  );
}

function Act({ children, onClick }: { readonly children: ReactNode; readonly onClick: () => void }) {
  return (
    <Button density="compact" hierarchy="tertiary" onClick={onClick} semantic="neutral" type="button">
      {children}
    </Button>
  );
}

type Fields = { title: string; description: string; acceptance: string; priority: number; type: (typeof TYPES)[number] };
type FormProps = {
  readonly title?: string;
  readonly description?: string;
  readonly acceptance?: string;
  readonly priority?: number;
  readonly onSave: (fields: Fields, ctx: Context) => Promise<void>;
  readonly onCancel: () => void;
  readonly children?: ReactNode;
};

export function BeadForm({ title = "", description = "", acceptance, priority = 2, onSave, onCancel, children }: FormProps) {
  const { t } = useMessages(messages);
  const [fields, setFields] = useState<Fields>({ title, description, acceptance: acceptance ?? "", priority, type: "task" });
  const saving = useAction();
  const isNew = acceptance === undefined;
  const set =
    <K extends keyof Fields>(name: K) =>
    (value: Fields[K]) =>
      setFields((before) => ({ ...before, [name]: value }));
  const ready = fields.title.trim() !== "";
  return (
    <form
      className={styles.form}
      onKeyDown={(event) => {
        // Let an open dropdown handle its own keys. React sends them here too, though the list is outside the form.
        const { currentTarget, target } = event;
        if (target instanceof Element && (!currentTarget.contains(target) || target.matches('[aria-expanded="true"]'))) return;
        if (event.key === "Escape") onCancel();
        if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) event.currentTarget.requestSubmit();
      }}
      onSubmit={(event) => {
        event.preventDefault();
        if (ready && !saving.pending) void saving.run((ctx) => onSave({ ...fields, title: fields.title.trim() }, ctx));
      }}
    >
      <Input aria-label={t("fieldTitle")} autoFocus maxLength={500} onValueChange={set("title")} placeholder={t("fieldTitle")} value={fields.title} />
      <TextArea aria-label={t("fieldText")} onValueChange={set("description")} placeholder={t("fieldText")} rows={isNew ? 3 : 8} value={fields.description} />
      {isNew ? null : (
        <Field.Root>
          <Field.Label>{t("fieldAcceptance")}</Field.Label>
          <TextArea onValueChange={set("acceptance")} rows={3} value={fields.acceptance} />
        </Field.Root>
      )}
      <div className={styles.actions}>
        {children}
        <Choice
          label={t("fieldPriority")}
          onChange={(value) => set("priority")(Number(value))}
          options={PRIORITIES.map((it) => ({ value: String(it), label: t(`p${it}`) }))}
          value={String(fields.priority)}
        />
        {isNew ? <Choice label={t("fieldType")} onChange={set("type")} options={TYPES.map((it) => ({ value: it, label: it }))} value={fields.type} /> : null}
        <span className={styles.finish}>
          <Act onClick={onCancel}>{t("cancel")}</Act>
          <Button disabled={!ready} pending={saving.pending} type="submit">
            {t(isNew ? "create" : "save")}
          </Button>
        </span>
      </div>
      <ErrorLine text={saving.error} />
    </form>
  );
}

type ChoiceProps<V extends string> = {
  readonly label: string;
  readonly value: V;
  readonly options: readonly { readonly value: V; readonly label: string }[];
  readonly onChange: (value: V) => void;
};

export function Choice<V extends string>({ label, value, options, onChange }: ChoiceProps<V>) {
  const popup = usePopup();
  return (
    <Dropdown.Root<V>
      items={options}
      onOpenChange={popup.onOpenChange}
      onValueChange={(next) => {
        if (next !== null && next !== value) onChange(next);
      }}
      open={popup.open}
      value={value}
    >
      <Dropdown.Trigger aria-label={label} className={styles.choice}>
        <Dropdown.Value />
        <Dropdown.Icon />
      </Dropdown.Trigger>
      <Dropdown.Portal>
        <Dropdown.Positioner align="start" sideOffset={4}>
          <Dropdown.Popup>
            <Dropdown.List>
              {options.map((option) => (
                <Dropdown.Item key={option.value} value={option.value}>
                  <Dropdown.ItemText>{option.label}</Dropdown.ItemText>
                  <Dropdown.ItemIndicator />
                </Dropdown.Item>
              ))}
            </Dropdown.List>
          </Dropdown.Popup>
        </Dropdown.Positioner>
      </Dropdown.Portal>
    </Dropdown.Root>
  );
}
