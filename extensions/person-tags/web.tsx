import { Button, ButtonLink, Stack } from "@earendil-works/elanor-react";
import { defineFacet, type Static, sessionOf } from "@earendil-works/pi-roam/v1";
import { ErrorLine, PersonIcon, type RequestFormProps, requestForm } from "@earendil-works/pi-roam/v1/web";
import { TranscriptEntryLink } from "@earendil-works/pi-roam/v1/web/transcript";
import { Tagged } from "./contract.ts";

// How a tag shows in the Inbox.
export default defineFacet((_host, self) => {
  requestForm(self, Tagged, TagForm, { icon: PersonIcon });
});

function TagForm({ workspace, input, canAnswer, pending, failed, answer }: RequestFormProps<Static<typeof Tagged.input>, Static<typeof Tagged.answer>>) {
  return (
    <Stack align="end" gap="small">
      <ErrorLine text={failed ? "That didn't work. Try again." : undefined} />
      <Stack align="center" direction="row" gap="small" wrap="wrap">
        <TranscriptEntryLink session={sessionOf(workspace)} conversation={input.conversation} entry={input.entry}>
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
