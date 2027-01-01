import { IconButton, Tooltip } from "@earendil-works/elanor-react";
import { useMessages, useNarrowViewport } from "@earendil-works/pi-roam/v1/web";
import type { AnswerFootProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { messages } from "./messages.ts";
import { QuoteIcon } from "./quote-icon.tsx";

export function AnswerFootWithAnnotate({ BuiltIn, ...props }: AnswerFootProps) {
  // Pi Roam offers quoting only where there is a message box, and Annotate needs one too.
  if (props.quote === null) return <BuiltIn {...props} BuiltIn={BuiltIn} />;
  const buttons = (
    <>
      {props.quoteButton}
      <AnnotateAnswer />
    </>
  );
  return <BuiltIn {...props} BuiltIn={BuiltIn} quoteButton={buttons} />;
}

const keepFocus = (event: { preventDefault(): void }): void => event.preventDefault();

/** `Annotating` listens for the click, because it has the message box. */
function AnnotateAnswer() {
  const { t } = useMessages(messages);
  const narrow = useNarrowViewport();
  return (
    <Tooltip.Root disabled={narrow}>
      <Tooltip.Trigger
        render={
          <IconButton aria-label={t("annotateAnswer")} data-annotate-answer="" onMouseDown={keepFocus} onPointerDown={keepFocus}>
            <QuoteIcon />
          </IconButton>
        }
      />
      <Tooltip.Portal>
        <Tooltip.Positioner>
          <Tooltip.Popup>{t("annotateAnswer")}</Tooltip.Popup>
        </Tooltip.Positioner>
      </Tooltip.Portal>
    </Tooltip.Root>
  );
}
