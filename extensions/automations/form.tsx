import { Button, Collapsible, Field, Input, TextArea } from "@earendil-works/elanor-react";
import { type Context, epochOf, PI_WORKSPACE, type Static, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
  type Access,
  ChevronRightIcon,
  ErrorLine,
  PickRow,
  RowList,
  SheetFrame,
  SwitchRow,
  useAction,
  useMakeIn,
  useMessages,
  useSelection,
  useWorkspace,
  ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { useId, useState } from "react";
import styles from "./automations.module.css";
import { type AutomationId, AutomationKind, Projects, type When } from "./contract.ts";
import { messages } from "./messages.ts";
import { automations as plugin } from "./plugin.ts";
import { type Draft, draftOf, emptyDraft, nameOf, REPEATS, type Repeat, whenOf } from "./src/draft.ts";

const zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

type Saved = { readonly name: string; readonly task: string; readonly check: string; readonly when: Static<typeof When> };

/** Makes one, in a new chat of its own. `start` fills in an example. */
export function NewAutomation({
  start,
  onClose,
  onMade,
}: {
  readonly start?: Partial<Draft>;
  readonly onClose: () => void;
  readonly onMade: (made: { workspace: WorkspaceId; thing: AutomationId }) => void;
}) {
  const { t } = useMessages(messages);
  const [project, setProject] = useState<WorkspaceId>(PI_WORKSPACE);
  const [draft, setDraft] = useState<Draft>(() => ({ ...emptyDraft(new Date(), zone()), ...start }));
  // Kept when making the automation fails, so that a second try makes no second chat.
  const [chat, setChat] = useState<WorkspaceId>();
  const projects = useSelection(Projects, { workspace: PI_WORKSPACE, screen: plugin.id("projects") });
  const place = useWorkspace(project, []);
  const make = place.kind === "ready" ? place.held.can.make : undefined;
  const makeIn = useMakeIn();
  const options = [{ value: PI_WORKSPACE as string, label: t("noProject") }].concat(
    projects.kind === "ready" ? projects.rows.map(({ row, name }) => ({ value: row as string, label: name })) : [],
  );
  const save = async ({ name, ...input }: Saved, ctx: Context) => {
    if (make === undefined) throw new Error(t("mayNotMake"));
    const workspace = chat ?? (await make.makeWorkspace({ kind: SessionWorkspace.name, name, input: {} }, ctx)).workspace;
    setChat(workspace);
    const { thing } = await makeIn(workspace, AutomationKind, { name, input }, ctx);
    onMade({ workspace, thing: thing as AutomationId });
  };
  return (
    <SheetFrame onClose={onClose} title={t("new")}>
      <Form draft={draft} onChange={setDraft} save={save} saveLabel={t("create")}>
        <PickRow label={t("project")} onPick={(value) => setProject(value as WorkspaceId)} options={options} value={project as string} />
      </Form>
    </SheetFrame>
  );
}

/** Changes one. */
export function EditAutomation({
  automation,
  workspace,
  thing,
  edit,
  onClose,
}: {
  readonly automation: Saved;
  readonly workspace: WorkspaceId;
  readonly thing: AutomationId;
  readonly edit: Access<typeof AutomationKind.contract, "edit">;
  readonly onClose: () => void;
}) {
  const { t } = useMessages(messages);
  const [before] = useState(() => draftOf(automation, new Date(), zone()));
  const [draft, setDraft] = useState(before);
  const place = useWorkspace(workspace, []);
  const save = async ({ name, task, check, when }: Saved, ctx: Context) => {
    // Another plan, even the same one, starts a finished one-off again: it is only given when it changed.
    const other = JSON.stringify(whenOf(before)) !== JSON.stringify(when);
    await edit.change({ task, check, ...(other ? { when } : {}) }, ctx);
    if (name !== automation.name && place.kind === "ready") await place.held.can.rename?.renameThing({ thing, name }, ctx);
    onClose();
  };
  return (
    <SheetFrame onClose={onClose} title={t("editTitle")}>
      <Form draft={draft} onChange={setDraft} save={save} saveLabel={t("save")} />
    </SheetFrame>
  );
}

/** What it does, then when: that is all most need. The rest is under More options. */
function Form({
  draft,
  onChange,
  save,
  saveLabel,
  children,
}: {
  readonly draft: Draft;
  readonly onChange: (draft: Draft) => void;
  readonly save: (saved: Saved, ctx: Context) => Promise<void>;
  readonly saveLabel: string;
  readonly children?: React.ReactNode;
}) {
  const { t } = useMessages(messages);
  const action = useAction();
  const ids = useId();
  const set = (fields: Partial<Draft>) => onChange({ ...draft, ...fields });
  const { task, name, check, repeat, time, weekday, moment, cron, timezone, bell } = draft;
  const when = whenOf(draft);
  const recurs = repeat !== "once" && repeat !== "webhook";
  const late = when?.kind === "once" && when.at <= Date.now();
  const repeats: Record<Repeat, string> = {
    hour: t("repeatHour"),
    day: t("repeatDay"),
    weekdays: t("repeatWeekdays"),
    week: t("repeatWeek"),
    once: t("repeatOnce"),
    webhook: t("repeatWebhook"),
    custom: t("repeatCustom"),
  };
  const submit = () => {
    if (when === undefined) return;
    const saved = when.kind === "once" ? { ...when, at: epochOf(when.at) } : when;
    void action.run((ctx) => save({ name: name.trim() || nameOf(task), task: task.trim(), check: check.trim(), when: saved }, ctx));
  };
  return (
    <form
      className={styles.form}
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <TextArea
        aria-label={t("task")}
        autoFocus
        maxLength={20_000}
        onValueChange={(task) => set({ task })}
        placeholder={t("taskPlaceholder")}
        rows={5}
        value={task}
      />
      <RowList>
        <PickRow
          label={t("repeat")}
          onPick={(value) => set({ repeat: value as Repeat })}
          options={REPEATS.map((value) => ({ value, label: repeats[value] }))}
          value={repeat}
        />
        {repeat === "week" ? (
          <PickRow
            label={t("weekday")}
            onPick={(value) => set({ weekday: Number(value) })}
            // Monday first. The first of January 2023 was a Sunday.
            options={[1, 2, 3, 4, 5, 6, 0].map((day) => ({
              value: `${day}`,
              label: new Date(2023, 0, 1 + day).toLocaleDateString(undefined, { weekday: "long" }),
            }))}
            value={`${weekday}`}
          />
        ) : null}
        {repeat === "day" || repeat === "weekdays" || repeat === "week" ? (
          <ValueRow
            control={
              <input
                className={styles.field}
                id={`${ids}time`}
                onChange={(event) => set({ time: event.currentTarget.value })}
                required
                type="time"
                value={time}
              />
            }
            label={<label htmlFor={`${ids}time`}>{t("time")}</label>}
            {...(timezone === zone() ? {} : { description: timezone })}
          />
        ) : null}
        {repeat === "once" ? (
          <ValueRow
            control={
              <input
                className={styles.field}
                id={`${ids}moment`}
                onChange={(event) => set({ moment: event.currentTarget.value })}
                required
                type="datetime-local"
                value={moment}
              />
            }
            label={<label htmlFor={`${ids}moment`}>{t("time")}</label>}
            {...(late ? { description: t("late") } : {})}
          />
        ) : null}
        {repeat === "custom" ? (
          <ValueRow
            control={
              <input
                className={styles.field}
                id={`${ids}cron`}
                onChange={(event) => set({ cron: event.currentTarget.value })}
                required
                spellCheck={false}
                value={cron}
              />
            }
            label={<label htmlFor={`${ids}cron`}>{t("cron")}</label>}
          />
        ) : null}
      </RowList>
      <Collapsible.Root>
        <Collapsible.Trigger className={styles.fold}>
          {t("moreOptions")}
          <ChevronRightIcon />
        </Collapsible.Trigger>
        <Collapsible.Panel className={styles.options}>
          <Field.Root>
            <Field.Label>{t("name")}</Field.Label>
            <Input maxLength={100} onValueChange={(name) => set({ name })} placeholder={nameOf(task)} value={name} />
          </Field.Root>
          <Field.Root>
            <Field.Label>{t("check")}</Field.Label>
            <TextArea maxLength={10_000} monospace onValueChange={(check) => set({ check })} rows={2} value={check} />
            <Field.Description>{t("checkHint")}</Field.Description>
          </Field.Root>
          {recurs || children !== undefined ? (
            <RowList>
              {recurs ? <SwitchRow checked={bell} label={t("bell")} onChange={(bell) => set({ bell })} /> : null}
              {children}
            </RowList>
          ) : null}
        </Collapsible.Panel>
      </Collapsible.Root>
      <ErrorLine text={action.error} />
      <div className={styles.formEnd}>
        <Button disabled={task.trim() === "" || when === undefined || late} hierarchy="primary" pending={action.pending} type="submit">
          {saveLabel}
        </Button>
      </div>
    </form>
  );
}
