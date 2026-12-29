import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { cn } from "./cn.ts";
import { RefreshCwIcon } from "./drawn/icons.js";
import { messages } from "./messages.ts";
import { Button } from "./primitives.tsx";

export function RefreshButton({ loading, onRefresh }: { readonly loading: boolean; readonly onRefresh: () => void }) {
  const { t } = useMessages(messages);
  return (
    <Button
      aria-label={t("refreshLabel")}
      className="text-muted-foreground"
      data-subscriptions-refresh=""
      onClick={onRefresh}
      iconOnly
      size="small"
      title={t("refreshLabel")}
      variant="ghost"
    >
      <RefreshCwIcon className={cn(loading && "animate-spin")} />
    </Button>
  );
}
