import { IconButton, Tooltip } from "@earendil-works/elanor-react";
import { useMessages, useNarrowViewport } from "@earendil-works/pi-roam/v1/web";
import type { AnswerFootProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { messages } from "./messages.ts";
import { QuoteIcon } from "./quote-icon.tsx";

export function AnswerFootWithCite({ BuiltIn, ...props }: AnswerFootProps) {
  // Pi Roam offers quoting only where there is a message box, and Cite needs one too.
  if (props.quote === null) return <BuiltIn {...props} BuiltIn={BuiltIn} />;
  const buttons = (
    <>
      {props.quoteButton}
      <CiteAnswer />
    </>
  );
  return <BuiltIn {...props} BuiltIn={BuiltIn} quoteButton={buttons} />;
}

const keepFocus = (event: { preventDefault(): void }): void => event.preventDefault();

/** `Citing` listens for the click, because it has the message box. */
function CiteAnswer() {
  const { t } = useMessages(messages);
  const narrow = useNarrowViewport();
  return (
    <Tooltip.Root disabled={narrow}>
      <Tooltip.Trigger
        render={
          <IconButton aria-label={t("citeAnswer")} data-cite-answer="" onMouseDown={keepFocus} onPointerDown={keepFocus}>
            <QuoteIcon />
          </IconButton>
        }
      />
      <Tooltip.Portal>
        <Tooltip.Positioner>
          <Tooltip.Popup>{t("citeAnswer")}</Tooltip.Popup>
        </Tooltip.Positioner>
      </Tooltip.Portal>
    </Tooltip.Root>
  );
}
