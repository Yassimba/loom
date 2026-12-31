import { type Popup, usePopup } from "@earendil-works/pi-roam/v1/web";
import { useCallback } from "react";

/** A popup that opens on hover, and that a press on its button doesn't close again. */
export function useStayingPopup(): Popup {
  const popup = usePopup();
  const { onOpenChange } = popup;
  const change = useCallback<Popup["onOpenChange"]>(
    (open, details) => {
      if (!open && details && "reason" in details && details.reason === "trigger-press") return;
      onOpenChange(open, details);
    },
    [onOpenChange],
  );
  return { ...popup, onOpenChange: change };
}
