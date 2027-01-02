import { Button } from "@earendil-works/elanor-react";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import { useMessages, usePageSlot } from "@earendil-works/pi-roam/v1/web";
import type { ComposerButtonProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { type Help, HelpNow } from "./contract.web.ts";
import { messages } from "./messages.ts";
import { useUnseen } from "./page.tsx";
import { fullName, STEPS, type StepId } from "./src/features.ts";
import { nextStep, stepsFor, withDone, withSeen } from "./src/progress.ts";
import { madeAfter } from "./src/session-time.ts";
import { Strip } from "./strip.tsx";
import { UpdateLine, usePutOff, useUpdate } from "./update.tsx";
import { useGuidePage, useHelp, useParts, useProgress } from "./use-guide.ts";

/** Under every message box: the hint for someone new or after an update, and the help with a step. */
export function UnderBox({ where: { session, conversation }, insert }: ComposerButtonProps) {
  if (session === undefined) return <InNewChat insert={insert} />;
  return conversation ? <InChat chat={`${session} ${conversation}`} insert={insert} key={conversation} session={session} /> : null;
}

type Insert = ComposerButtonProps["insert"];

/** Puts the help's text into the message box once. */
function useFill(help: Help | null, setHelp: (help: Help) => void, isHere: boolean, insert: Insert) {
  const marker = useRef<HTMLDivElement>(null);
  const fill = useEffectEvent((text: string) => {
    if (!help) return;
    // Pi keeps an unsent message, so the text can still be there from an earlier try.
    const box = marker.current?.closest("[data-composer]") ?? document;
    if (!box.querySelector("[data-composer-field]")?.textContent?.includes(text.trim())) insert(text);
    setHelp({ ...help, fill: "" });
  });
  const text = isHere ? (help?.fill ?? "") : "";
  useEffect(() => {
    if (text !== "") fill(text);
  }, [text]);
  return marker;
}

function InNewChat({ insert }: { readonly insert: Insert }) {
  const { t } = useMessages(messages);
  const [help, setHelp] = usePageSlot(HelpNow);
  const isHere = help !== null && help.chat === null;
  const marker = useFill(help, setHelp, isHere, insert);
  if (!isHere) return <Hint />;
  const step = STEPS.find(({ id }) => id === help.step);
  return (
    <Strip marker={marker} text={step?.before ?? t("pressSend")}>
      <Button hierarchy="tertiary" onClick={() => setHelp(null)}>
        {t("stop")}
      </Button>
    </Strip>
  );
}

function Hint() {
  const { progress } = useProgress();
  const parts = useParts();
  const update = useUpdate();
  const isPutOff = usePutOff();
  // Someone new first gets to know Loom, and "Not now" must not bring the next line.
  const isNewHere = progress?.seen === null && parts !== undefined && stepsFor(parts.isOn).length > 0;
  const [wasNewHere, setWasNewHere] = useState(false);
  if (isNewHere && !wasNewHere) setWasNewHere(true);
  const showsUpdate = update && !isNewHere && !wasNewHere && (update.step !== "offer" || isPutOff === false);
  return showsUpdate ? <UpdateLine canPutOff update={update} /> : <GuideHint />;
}

function GuideHint() {
  const { t } = useMessages(messages);
  const [isPutOff, setIsPutOff] = useState(false);
  const page = useGuidePage();
  const parts = useParts();
  const news = useUnseen();
  const { progress, save } = useProgress();
  if (isPutOff) return <Strip isQuiet text={t("whereItIs")} />;
  if (!page || !parts || !progress) return null;
  const isNewHere = progress.seen === null;
  if (!isNewHere && !news[0]) return null;
  if (isNewHere && stepsFor(parts.isOn).length === 0) return null;
  const putOff = () => {
    save(withSeen(progress));
    setIsPutOff(true);
  };
  return (
    <Strip isQuiet text={news[0] ? t("newInLoom", news[0].title) : t("newHere")}>
      <Button hierarchy="secondary" onClick={() => page.open(isNewHere ? "start" : "news")}>
        {t(isNewHere ? "showMe" : "seeNews")}
      </Button>
      <Button hierarchy="tertiary" onClick={putOff}>
        {t(isNewHere ? "notNow" : "dismiss")}
      </Button>
    </Strip>
  );
}

function InChat({ chat, session, insert }: { readonly chat: string; readonly session: SessionId; readonly insert: Insert }) {
  const [help, setHelp] = usePageSlot(HelpNow);
  const marker = useFill(help, setHelp, help?.chat === chat, insert);
  const take = useEffectEvent(() => {
    if (help === null || help.chat !== null || !madeAfter(session, help.startedAt)) return;
    setHelp(help.step === null ? null : { ...help, chat, fill: "" });
  });
  useEffect(() => take(), []);
  if (help?.chat !== chat || help.step === null) return null;
  return <WithStep help={help} key={help.step} marker={marker} setHelp={setHelp} step={help.step} />;
}

type WithStepProps = {
  readonly help: Help;
  readonly step: StepId;
  readonly marker: React.Ref<HTMLDivElement>;
  readonly setHelp: (help: Help | null) => void;
};

function WithStep({ help, step, marker, setHelp }: WithStepProps) {
  const { t } = useMessages(messages);
  const page = useGuidePage();
  const parts = useParts();
  const start = useHelp();
  const { progress, save } = useProgress();
  const works = useEffectEvent(() => {
    if (progress) save(withDone(progress, step));
    setHelp({ ...help, works: true });
  });
  const isReady = progress !== undefined;
  useEffect(() => {
    if (isReady && !help.works) return whenDone(step, () => works());
  }, [isReady, help.works, step]);
  if (!parts || !progress) return null;
  const steps = stepsFor(parts.isOn);
  const next = nextStep(parts.isOn, [...progress.done, step]);
  const goOn = () => {
    // A step to click an answer needs a question of its own, so it gets a new chat.
    if (next?.id === "card") return start(next.id, next.prompt);
    if (next) setHelp({ ...help, step: next.id, works: false });
  };
  if (help.works)
    return (
      <Strip isDone marker={marker} text={`${t("works")} ${next ? t("progress", progress.done.length, steps.length) : t("allDone")}`}>
        {next ? (
          <Button hierarchy="primary" onClick={goOn}>
            {t("next", next.does)}
          </Button>
        ) : (
          <Button
            hierarchy="primary"
            onClick={() => {
              setHelp(null);
              page?.open("start");
            }}
          >
            {t("seeMore")}
          </Button>
        )}
        <Button hierarchy="tertiary" onClick={() => setHelp(null)}>
          {t("stop")}
        </Button>
      </Strip>
    );
  return (
    <Strip marker={marker} text={STEPS.find(({ id }) => id === step)?.after ?? ""}>
      {next ? (
        <Button hierarchy="tertiary" onClick={goOn}>
          {t("skip")}
        </Button>
      ) : null}
      <Button hierarchy="tertiary" onClick={() => setHelp(null)}>
        {t("stop")}
      </Button>
    </Strip>
  );
}

const SENT: Record<Exclude<StepId, "card">, string> = { annotate: `${fullName("cite")}.passage`, skill: "pi.prompt.skill" };

/** Calls `then` once the person did the step. Pi has no event for this, so it looks at the page. */
function whenDone(step: StepId, then: () => void): () => void {
  if (step === "card") {
    const onClick = ({ target }: MouseEvent) => {
      if (target instanceof Element && target.closest("[data-genui-card]") && target.closest("button, input, label, [role=radio], [role=button]")) then();
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }
  const isSent = () =>
    [...document.querySelectorAll(`[data-mention-type="${SENT[step]}"], [data-mention-open="${SENT[step]}"]`)].some(
      (it) => it.closest("[data-composer-field]") === null,
    );
  if (isSent()) {
    then();
    return () => {};
  }
  const observer = new MutationObserver(() => {
    if (!isSent()) return;
    observer.disconnect();
    then();
  });
  observer.observe(document.body, { childList: true, subtree: true });
  return () => observer.disconnect();
}
