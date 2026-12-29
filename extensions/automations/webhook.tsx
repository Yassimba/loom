import { Button, CodeSnippet, Collapsible, CopyButton, Field, TextArea } from "@earendil-works/elanor-react";
import type { Static } from "@earendil-works/pi-roam/v1";
import { type Access, ChevronRightIcon, ErrorLine, SheetFrame, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useState } from "react";
import styles from "./automations.module.css";
import type { AutomationKind, Run } from "./contract.ts";
import { messages } from "./messages.ts";
import { BODY_MAX, curlOf, isJson, pretty } from "./src/payload.ts";

type Edit = Access<typeof AutomationKind.contract, "edit">;

/** Whether a webhook brought `run` something. A hello brings nothing. */
export const called = ({ from, state }: Static<typeof Run>) => (from === "webhook" || from === "example") && state !== "connected";

/** Before its first call: where to send one, and a way to see it work now. */
export function WebhookSetup({ edit, connected }: { readonly edit: Edit; readonly connected: boolean }) {
  const { t } = useMessages(messages);
  const action = useAction(edit);
  const address = useAddress(edit, action);
  return (
    <section className={styles.setup}>
      <div>
        <h2 className={styles.heading}>{t("address")}</h2>
        <div className={styles.address}>
          <CodeSnippet variant="line">{address?.url ?? " "}</CodeSnippet>
          <CopyButton aria-label={t("copyAddress")} disabled={!address} hierarchy="secondary" value={address?.url ?? ""} />
        </div>
        <p className={styles.quiet}>{address === undefined ? null : t(address.public ? "addressPublic" : "addressLocal")}</p>
        <ErrorLine text={action.error} />
      </div>
      <Example edit={edit} url={address?.url} />
      <p className={styles.quiet} role="status">
        {t(connected ? "waitingConnected" : "waiting")}
      </p>
    </section>
  );
}

/** Once it is in use: its address, and another example like the last call. */
export function WebhookActions({ edit, last }: { readonly edit: Edit; readonly last: string | undefined }) {
  const { t } = useMessages(messages);
  const action = useAction(edit);
  const address = useAddress(edit, action);
  const [open, setOpen] = useState(false);
  return (
    <section className={styles.webhook}>
      <CopyButton disabled={!address} hierarchy="secondary" value={address?.url ?? ""}>
        {t("copyAddress")}
      </CopyButton>
      <Button hierarchy="secondary" onClick={() => setOpen(true)}>
        {t("send")}
      </Button>
      {address?.public === false ? <p className={styles.quiet}>{t("addressLocal")}</p> : null}
      <ErrorLine text={action.error} />
      {open ? (
        <SheetFrame onClose={() => setOpen(false)} title={t("send")}>
          <Example edit={edit} last={last} onSent={() => setOpen(false)} url={address?.url} />
        </SheetFrame>
      ) : null}
    </section>
  );
}

/** Data to send, from here or with curl. It starts as what the run `last` got. */
function Example({
  edit,
  url,
  last,
  onSent,
}: {
  readonly edit: Edit;
  readonly url: string | undefined;
  readonly last?: string | undefined;
  readonly onSent?: () => void;
}) {
  const { t } = useMessages(messages);
  const action = useAction(edit);
  const [typed, setTyped] = useState<string>();
  // Kept, so that a call meanwhile does not change what somebody is reading.
  const [start] = useState(last);
  const before = useData(edit, start);
  const data =
    typed ?? (before.data && isJson(before.data) ? pretty(before.data) : before.pending ? "" : pretty(JSON.stringify({ message: t("exampleText") })));
  const send = async () => {
    const sent = await action.run((ctx) => edit.example({ data }, ctx));
    if (sent.kind === "done") onSent?.();
  };
  return (
    <form
      className={styles.example}
      onSubmit={(event) => {
        event.preventDefault();
        void send();
      }}
    >
      <Field.Root>
        <Field.Label>{t("example")}</Field.Label>
        <TextArea maxLength={BODY_MAX} monospace onValueChange={setTyped} rows={6} spellCheck={false} value={data} />
        <Field.Description>{t("exampleHint")}</Field.Description>
      </Field.Root>
      <ErrorLine text={action.error} />
      <div className={styles.exampleEnd}>
        <Button disabled={data.trim() === ""} hierarchy="primary" pending={action.pending} type="submit">
          {t("send")}
        </Button>
        <CopyButton disabled={url === undefined} hierarchy="tertiary" value={curlOf(url ?? "", data)}>
          {t("copyCurl")}
        </CopyButton>
      </div>
    </form>
  );
}

/** What a call brought, under its run. */
export function RunData({ edit, run }: { readonly edit: Edit; readonly run: string }) {
  const { t } = useMessages(messages);
  const [open, setOpen] = useState(false);
  return (
    <Collapsible.Root onOpenChange={setOpen} open={open}>
      <Collapsible.Trigger className={styles.fold}>
        {t("data")}
        <ChevronRightIcon />
      </Collapsible.Trigger>
      <Collapsible.Panel>{open ? <Data edit={edit} run={run} /> : null}</Collapsible.Panel>
    </Collapsible.Root>
  );
}

function Data({ edit, run }: { readonly edit: Edit; readonly run: string }) {
  const { t } = useMessages(messages);
  const { data, error } = useData(edit, run);
  if (error !== undefined) return <ErrorLine text={error} />;
  if (data === undefined) return null;
  if (data === "") return <p className={styles.quiet}>{t("dataGone")}</p>;
  const text = pretty(data);
  return (
    <CodeSnippet actions={<CopyButton value={text} />} className={styles.data}>
      {text}
    </CodeSnippet>
  );
}

/** What `run` was called with; `undefined` until it is here. */
function useData(edit: Edit, run: string | undefined) {
  const { run: act, error } = useAction(edit);
  const [data, setData] = useState<string>();
  useEffect(() => {
    if (run === undefined) return;
    void act((ctx) => edit.data({ run }, ctx)).then((got) => got.kind === "done" && setData(got.value.data));
  }, [act, run]);
  return { data, error, pending: run !== undefined && data === undefined && error === undefined };
}

/** Where it is called; `undefined` until it is known. */
function useAddress(edit: Edit, { run: act }: ReturnType<typeof useAction>) {
  const [address, setAddress] = useState<{ readonly url: string; readonly public: boolean }>();
  useEffect(() => {
    void act((ctx) => edit.address({}, ctx)).then((got) => got.kind === "done" && setAddress(got.value));
  }, [act]);
  return address;
}
