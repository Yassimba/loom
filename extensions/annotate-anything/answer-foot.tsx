import { IconButton, Tooltip } from "@earendil-works/elanor-react";
import { EditIcon, useMessages, useNarrowViewport } from "@earendil-works/pi-roam/v1/web";
import type { AnswerFootProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { messages } from "./messages.ts";

/** Takes the place of Pi's own Quote, which does the same without a comment. */
export function AnswerFootWithAnnotate({ BuiltIn, ...props }: AnswerFootProps) {
  const { t } = useMessages(messages);
  // Pi Roam offers quoting only where there is a message box, and Annotate needs one too.
  return <BuiltIn {...props} BuiltIn={BuiltIn} quoteButton={props.quote === null ? null : <AnnotateWhole label={t("annotateAnswer")} />} />;
}

const keepFocus = (event: { preventDefault(): void }): void => event.preventDefault();

/** `Annotating` listens for the click, because it has the message box. */
export function AnnotateWhole({ label }: { readonly label: string }) {
  const narrow = useNarrowViewport();
  return (
    <Tooltip.Root disabled={narrow}>
      <Tooltip.Trigger
        render={
          <IconButton aria-label={label} data-annotate-whole="" onMouseDown={keepFocus} onPointerDown={keepFocus}>
            <EditIcon />
          </IconButton>
        }
      />
      <Tooltip.Portal>
        <Tooltip.Positioner>
          <Tooltip.Popup>{label}</Tooltip.Popup>
        </Tooltip.Positioner>
      </Tooltip.Portal>
    </Tooltip.Root>
  );
}
