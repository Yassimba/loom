import { Button, ButtonLink, Stack } from "@earendil-works/elanor-react";
import { type FacetHost, type FacetSelf, type PiRoamPrincipal, type Static, sessionOf } from "@earendil-works/pi-roam/v1";
import { ErrorLine, PersonIcon, type RequestFormProps, requestForm } from "@earendil-works/pi-roam/v1/web";
import { TranscriptEntryLink } from "@earendil-works/pi-roam/v1/web/transcript";
import { useState } from "react";
import { Tagged } from "./contract.ts";
import { canOffer, notifyTags } from "./notifications.ts";

/** Tags in the Inbox, and as notifications. */
export function showTags(host: FacetHost<PiRoamPrincipal>, self: FacetSelf) {
  notifyTags(host);
  requestForm(self, Tagged, TagForm, { icon: PersonIcon });
}

function TagForm({ workspace, input, canAnswer, pending, failed, answer }: RequestFormProps<Static<typeof Tagged.input>, Static<typeof Tagged.answer>>) {
  const [offer, setOffer] = useState(canOffer);
  return (
    <Stack align="end" gap="small">
      <ErrorLine text={failed ? "That didn't work. Try again." : undefined} />
      <Stack align="center" direction="row" gap="small" wrap="wrap">
        {offer && (
          <Button hierarchy="tertiary" onClick={() => void Notification.requestPermission().then(() => setOffer(canOffer()))}>
            Turn on notifications
          </Button>
        )}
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
