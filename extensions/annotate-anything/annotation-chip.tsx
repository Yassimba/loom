import { Chip } from "@earendil-works/elanor-react";
import { Popover, useMessages, usePopup } from "@earendil-works/pi-roam/v1/web";
import type { ChipProps, LookProps } from "@earendil-works/pi-roam/v1/web/mentions";
import { TranscriptEntryLink } from "@earendil-works/pi-roam/v1/web/transcript";
import { type ComponentProps, useEffect, useEffectEvent, useLayoutEffect, useRef } from "react";
import styles from "./annotate.module.css";
import { AnnotationMention, type AnnotationSubject, annotationInFull, annotationLabel, oneLine } from "./contract.ts";
import { messages, namesIn } from "./messages.ts";
import { QuoteIcon } from "./quote-icon.tsx";

type Entry = ComponentProps<typeof TranscriptEntryLink>["entry"];

export function AnnotationChip({ subject, place, WithTooltip }: ChipProps<AnnotationSubject>) {
  const { t } = useMessages(messages);
  const names = namesIn(t);
  const annotated = annotationInFull(subject, names);
  const comment = oneLine(subject.comment, 120);
  return (
    <WithTooltip
      render={
        <Chip.Root
          className={place === "composer" ? styles.editable : undefined}
          data-chip-kind="mention"
          data-annotate-chip=""
          data-mention-type={AnnotationMention.name}
          density="compact"
          variant="soft"
        />
      }
      tooltip={comment === "" ? annotated : `${annotated}\n\n${subject.comment}`}
    >
      <Chip.Icon>
        <QuoteIcon />
      </Chip.Icon>
      <Chip.Label className={comment === "" ? undefined : styles.annotated}>{annotationLabel(subject, 60, names)}</Chip.Label>
      {comment === "" ? null : <Chip.Label>{comment}</Chip.Label>}
    </WithTooltip>
  );
}

export function AnnotationLook({ subject, origin, ended }: LookProps<AnnotationSubject>) {
  const { t } = useMessages(messages);
  const popup = usePopup();
  const { open, onOpenChange } = popup;
  const opened = useRef(false);
  const closed = useEffectEvent(() => ended("closed"));
  useLayoutEffect(() => onOpenChange(true), [onOpenChange]);
  useEffect(() => {
    if (open) opened.current = true;
    else if (opened.current) closed();
  }, [open]);
  return (
    <Popover.Root popup={popup}>
      <Popover.Portal>
        <Popover.Positioner anchor={origin} side="top">
          <Popover.Popup aria-label={t("annotation")} className={`${styles.card} ${styles.look}`} data-annotate-look="">
            <blockquote className={styles.quote}>{subject.thing === undefined ? `“${subject.text}”` : annotationInFull(subject, namesIn(t))}</blockquote>
            {subject.comment === "" ? null : <p className={styles.said}>{subject.comment}</p>}
            {subject.entry === undefined ? null : (
              <TranscriptEntryLink conversation={subject.conversation} entry={subject.entry as Entry} session={subject.session}>
                {(href) => (
                  <a className={styles.link} href={href}>
                    {t("goTo")}
                  </a>
                )}
              </TranscriptEntryLink>
            )}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
