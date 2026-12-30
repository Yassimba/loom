// One bead: its line, and all of it below that when it is open.
import { Markdown } from "@earendil-works/elanor-markdown/react";
import { Button, Dropdown, Field, IconButton, Input, Skeleton, TextArea } from "@earendil-works/elanor-react";
import type { Context, SessionId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { CloseIcon, ErrorLine, Menu, MoreHorizIcon, useAction, useLinks, useMessages, usePopup, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, useEffect, useRef, useState } from "react";
import styles from "./beads.module.css";
import { type Bead, type Detail, TYPES } from "./contract.ts";
import { messages } from "./messages.ts";
import { nameOf } from "./src/actor.ts";
import type { Doing } from "./use-beads.ts";

const FACTS = ["info", "activity"] as const;
const PRIORITIES = [0, 1, 2, 3, 4] as const;

export type RowProps = {
  readonly bead: Bead;
  /** Said when beads of several projects are shown. */
  readonly projectName: string | undefined;
  readonly plain: Doing;
  /** The chat this list is beside. */
  readonly here: SessionId | undefined;
  readonly open: boolean;
  readonly onOpen: (bead: Pick<Bead, "project" | "id">) => void;
};

/** What a view of the page shows its beads with. */
export type ViewProps = {
  readonly beads: readonly Bead[];
  readonly plain: Doing;
  /** The `keyOf` the one that is open. */
  readonly opened: string | undefined;
  readonly onOpen: RowProps["onOpen"];
  readonly projectNameOf: (bead: Bead) => string | undefined;
};

/** Only what nothing else in the view says. The rest is in the open bead, and the search finds it. */
export function About({ bead, projectName }: Pick<RowProps, "bead" | "projectName">) {
  const by = bead.group === "working" && bead.session === "" ? nameOf(bead.assignee) : "";
  if (by === "" && !projectName) return null;
  return (
    <span className={styles.about}>
      {by === "" ? null : <span className={styles.who}>{by}</span>}
      {projectName ? <span className={styles.project}>{projectName}</span> : null}
    </span>
  );
}

export function BeadRow(props: RowProps) {
  const { bead, projectName, plain, here, open, onOpen } = props;
  const starting = useAction();
  return (
    <li className={styles.item} data-bead={bead.id} data-open={open ? "" : undefined}>
      <div className={styles.row}>
        <button aria-expanded={open} className={styles.open} onClick={() => onOpen(bead)} title={bead.title} type="button">
          <span className={styles.title}>{bead.title}</span>
          <About bead={bead} projectName={projectName} />
        </button>
        <span className={styles.end}>
          {bead.session !== "" && bead.group !== "done" && bead.session !== here ? <Chat session={bead.session} /> : null}
          {bead.group === "ready" && !open ? <Start bead={bead} here={here} hierarchy="tertiary" plain={plain} starting={starting} /> : null}
        </span>
      </div>
      {open ? <Opened {...props} starting={starting} /> : null}
      <ErrorLine text={starting.error} />
    </li>
  );
}

type PanelProps = Omit<RowProps, "here" | "open" | "projectName"> & {
  /** Begins with the question whether to take it from who works on it. */
  readonly releasing: boolean;
  readonly onClose: () => void;
};

/** An open bead beside the board or the map. */
export function BeadPanel(props: PanelProps) {
  const { bead, onClose } = props;
  const { t } = useMessages(messages);
  const starting = useAction();
  const heading = useRef<HTMLHeadingElement>(null);
  // Who opened it with the keyboard goes on from here, and afterwards from where it was opened.
  useEffect(() => {
    const opener = document.activeElement;
    heading.current?.focus();
    return () => {
      // Unless the focus went elsewhere: what had it in the panel is gone by now.
      if (document.activeElement === document.body && opener instanceof HTMLElement) opener.focus({ preventScroll: true });
    };
  }, []);
  return (
    <aside
      aria-label={bead.title}
      className={styles.panel}
      data-bead-panel={bead.id}
      onKeyDown={(event) => {
        // A menu and a text take the key first. React also passes on the keys of a menu, which is drawn outside the panel.
        const { currentTarget, target } = event;
        const isOwn = target instanceof Element && currentTarget.contains(target) && !target.closest("form");
        if (event.key === "Escape" && !event.defaultPrevented && isOwn) onClose();
      }}
    >
      <div className={styles.panelHead}>
        <h2 className={styles.panelTitle} ref={heading} tabIndex={-1}>
          {bead.title}
        </h2>
        <IconButton aria-label={t("closePanel")} density="compact" hierarchy="tertiary" onClick={onClose} semantic="neutral" type="button">
          <CloseIcon />
        </IconButton>
      </div>
      <Opened {...props} here={undefined} open starting={starting} />
      <ErrorLine text={starting.error} />
    </aside>
  );
}

/** The chat that works on it, and whether it does. */
export function Chat({ session }: { readonly session: string }) {
  const { t } = useMessages(messages);
  const links = useLinks();
  const held = useWorkspace(session as WorkspaceId, FACTS);
  if (held.kind === "loading") return null;
  if (held.kind !== "ready") return <span className={styles.chat}>{t("chatGone")}</span>;
  const { attention } = held.held.data.activity;
  const state = attention === "working" ? "chatWorking" : attention === "failed" ? "chatFailed" : "chatStopped";
  return (
    <a
      className={styles.chat}
      data-state={state}
      href={links.href({ kind: "workspace", workspace: session as WorkspaceId })}
      title={`${held.held.data.info.name} (${t(state)})`}
    >
      <span aria-hidden="true" className={styles.dot} />
      {/* That it works is what its place says already. */}
      <span className={state === "chatWorking" ? styles.hidden : undefined}>{t(state)}</span>
    </a>
  );
}

type Starting = ReturnType<typeof useAction>;
type StartProps = Pick<RowProps, "bead" | "here" | "plain"> & {
  readonly starting: Starting;
  readonly hierarchy: "primary" | "tertiary";
};

/** Starts a chat on a bead and goes there; `inChat`: in the chat this list is beside, not in a new one. */
function useStart({ bead: { project, id }, here, plain, starting }: Omit<StartProps, "hierarchy">) {
  const links = useLinks();
  return (inChat: boolean) =>
    void starting.run(async (ctx) => {
      const { session } = await plain.start({ project, id, session: inChat && here ? here : null }, ctx);
      if (session !== here) links.open({ kind: "workspace", workspace: session });
    });
}

function Start({ hierarchy, ...props }: StartProps) {
  const { t } = useMessages(messages);
  const start = useStart(props);
  return (
    <Button density="compact" hierarchy={hierarchy} onClick={() => start(false)} pending={props.starting.pending} title={t("startNew")}>
      {t("start")}
    </Button>
  );
}

function Opened({
  bead,
  plain,
  here,
  onOpen,
  starting,
  releasing = false,
}: Omit<RowProps, "projectName"> & { readonly starting: Starting; readonly releasing?: boolean }) {
  const { project, id, updatedAt, group } = bead;
  const { t } = useMessages(messages);
  const [detail, setDetail] = useState<Detail>();
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState("");
  /** What the person is about to do, which takes the place of the buttons. */
  const [doing, setDoing] = useState<"comment" | "release" | undefined>(releasing ? "release" : undefined);
  const popup = usePopup();
  const start = useStart({ bead, here, plain, starting });
  const { run: read, error: unread } = useAction();
  const act = useAction();
  // biome-ignore lint/correctness/useExhaustiveDependencies: `updatedAt` says that there is something new to read.
  useEffect(() => {
    // The editor saves over what it began with, or br refuses: it must not learn of anything newer.
    if (editing) return;
    void read(async (ctx) => setDetail(await plain.show({ project, id }, ctx)));
  }, [read, plain, project, id, updatedAt, editing]);
  if (!detail)
    return (
      <div className={styles.detail}>
        <ErrorLine text={unread} />
        {unread ? null : <Skeleton loading style={{ blockSize: "3rem" }} />}
      </div>
    );
  if (editing)
    return (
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
    );
  const one = { project, id };
  const say = (how: "comment" | "answer") =>
    void act.run(async (ctx) => {
      await plain[how]({ ...one, text: text.trim() }, ctx);
      setText("");
      setDoing(undefined);
      setDetail(await plain.show(one, ctx));
    });
  const links = (title: string, list: Detail["blockers"]) =>
    list.length === 0 ? null : (
      <Part title={title}>
        <ul className={styles.links}>
          {list.map((it) => (
            <li key={it.id}>
              <button className={styles.link} data-status={it.status} onClick={() => onOpen({ project, id: it.id })} type="button">
                {it.title}
              </button>
            </li>
          ))}
        </ul>
      </Part>
    );
  const how = group === "you" ? "answer" : "comment";
  const writing = how === "answer" || doing === "comment";
  const rest = (
    <Menu.Root popup={popup}>
      <Menu.Trigger render={<IconButton aria-label={t("more")} density="compact" hierarchy="tertiary" semantic="neutral" type="button" />}>
        <MoreHorizIcon />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner align="start" sideOffset={4}>
          <Menu.Popup>
            {group === "ready" && here ? <Menu.Item onClick={() => start(true)}>{t("startHere")}</Menu.Item> : null}
            {writing ? null : <Menu.Item onClick={() => setDoing("comment")}>{t("comment")}</Menu.Item>}
            <Menu.Item onClick={() => setEditing(true)}>{t("edit")}</Menu.Item>
            {bead.assignee === "" ? null : <Menu.Item onClick={() => setDoing("release")}>{t("release")}</Menu.Item>}
            <Menu.Item onClick={() => void act.run((ctx) => plain.close(one, ctx))}>{t("close")}</Menu.Item>
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
  return (
    <div className={styles.detail}>
      <p className={styles.facts}>{bead.id}</p>
      {detail.description === "" ? null : <Markdown text={detail.description} />}
      {(
        [
          ["fieldAcceptance", detail.acceptance],
          ["design", detail.design],
          ["notes", detail.notes],
          ["closedBecause", detail.closeReason],
        ] as const
      ).map(([title, words]) =>
        words === "" ? null : (
          <Part key={title} title={t(title)}>
            <Markdown text={words} />
          </Part>
        ),
      )}
      {links(t("blockers"), detail.blockers)}
      {links(t("partOf"), detail.parents)}
      {links(t("parts"), detail.children)}
      {detail.comments.length === 0 ? null : (
        <Part title={t("comments")}>
          {detail.comments.map((it) => (
            <div className={styles.comment} key={`${it.at}${it.text}`}>
              <span className={styles.quiet}>{nameOf(it.author)}</span>
              <Markdown text={it.text} />
            </div>
          ))}
        </Part>
      )}
      <div className={styles.foot}>
        {group === "done" ? (
          <div className={styles.actions}>
            <Act onClick={() => void act.run((ctx) => plain.reopen(one, ctx))} pending={act.pending}>
              {t("reopen")}
            </Act>
          </div>
        ) : doing === "release" ? (
          <>
            <p className={styles.quiet}>{t("releaseText", bead.session === "" ? nameOf(bead.assignee) : t("itsChat"))}</p>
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
          </>
        ) : writing ? (
          <form
            className={styles.say}
            onKeyDown={(event) => {
              if (event.key === "Escape") setDoing(undefined);
              if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) event.currentTarget.requestSubmit();
            }}
            onSubmit={(event) => {
              event.preventDefault();
              if (text.trim() !== "" && !act.pending) say(how);
            }}
          >
            <TextArea aria-label={t(how)} autoFocus={doing === "comment"} onValueChange={setText} rows={2} value={text} />
            <div className={styles.actions}>
              <Button density="compact" disabled={text.trim() === ""} pending={act.pending} type="submit">
                {t(how)}
              </Button>
              {how === "answer" ? rest : <Act onClick={() => setDoing(undefined)}>{t("cancel")}</Act>}
            </div>
          </form>
        ) : (
          <div className={styles.actions}>
            {group === "ready" ? <Start bead={bead} here={here} hierarchy="primary" plain={plain} starting={starting} /> : null}
            {bead.session === "" || bead.session === here ? null : <OpenChat session={bead.session} />}
            {rest}
          </div>
        )}
      </div>
      <ErrorLine text={act.error ?? unread} />
    </div>
  );
}

function OpenChat({ session }: { readonly session: string }) {
  const { t } = useMessages(messages);
  const links = useLinks();
  const held = useWorkspace(session as WorkspaceId, FACTS);
  if (held.kind !== "ready") return null;
  return (
    <Button density="compact" onClick={() => links.open({ kind: "workspace", workspace: session as WorkspaceId })}>
      {t("openChat")}
    </Button>
  );
}

function Act({ children, onClick, pending = false }: { readonly children: ReactNode; readonly onClick: () => void; readonly pending?: boolean }) {
  return (
    <Button density="compact" hierarchy="tertiary" onClick={onClick} pending={pending} semantic="neutral" type="button">
      {children}
    </Button>
  );
}

function Part({ title, children }: { readonly title: string; readonly children: ReactNode }) {
  return (
    <section>
      <h3 className={styles.part}>{title}</h3>
      {children}
    </section>
  );
}

type Fields = { title: string; description: string; acceptance: string; priority: number; type: (typeof TYPES)[number] };
type FormProps = {
  readonly title?: string;
  readonly description?: string;
  /** Left out for a new bead, which has a type instead. */
  readonly acceptance?: string;
  readonly priority?: number;
  readonly onSave: (fields: Fields, ctx: Context) => Promise<void>;
  readonly onCancel: () => void;
  /** More to choose, before the other choices. */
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
        // A key in an open list is the list's: React passes it on, though the list is drawn outside the form.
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
