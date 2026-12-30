import { Button, ButtonLink, Stack } from "@earendil-works/elanor-react";
import type { SessionId, Static } from "@earendil-works/pi-roam/v1";
import { ErrorLine, type RequestFormProps } from "@earendil-works/pi-roam/v1/web";
import { TranscriptEntryLink } from "@earendil-works/pi-roam/v1/web/transcript";
import type { Tagged } from "./contract.ts";

type TagFormProps = RequestFormProps<Static<typeof Tagged.input>, Static<typeof Tagged.answer>> & { session: SessionId };

/** A tag in the Inbox: the way to its message, and Done. */
export function TagForm({ session, input, canAnswer, pending, failed, answer }: TagFormProps) {
  return (
    <Stack align="end" gap="small">
      <ErrorLine text={failed ? "That didn't work. Try again." : undefined} />
      <Stack align="center" direction="row" gap="small" wrap="wrap">
        <TranscriptEntryLink session={session} conversation={input.conversation} entry={input.entry}>
          {(href) => (
            <ButtonLink hierarchy="secondary" href={href}>
              Open message
            </ButtonLink>
          )}
        </TranscriptEntryLink>
        {canAnswer && (
          <Button disabled={pending} onClick={() => void answer({})}>
            Done
          </Button>
        )}
      </Stack>
    </Stack>
  );
}
