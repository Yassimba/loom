import type { KindName } from "@earendil-works/pi-roam/v1";
import { ProviderMark } from "@earendil-works/pi-roam/v1/web/providers";
import { ClaudeMark } from "./claude-mark.tsx";
import { cn } from "./cn.ts";
import type { SubscriptionAccount } from "./contract.ts";

export function AccountMark({
  account,
  size = 16,
  oneColor = false,
}: {
  readonly account: SubscriptionAccount;
  readonly size?: number;
  /** Draws the logo in the text's colour in place of its own. */
  readonly oneColor?: boolean;
}) {
  if (account.provider === "anthropic") return <ClaudeMark size={size} {...(oneColor ? { color: "currentColor" } : {})} />;
  const kind = account.thingKind ?? (`pi.providers.${account.provider}` as KindName);
  return (
    // A button makes the icons in it 16px, so the mark takes its size from here.
    <span className={cn("shrink-0 [&_svg]:block [&_svg]:size-full!", oneColor && "[&_path]:fill-current!")} style={{ width: size, height: size }}>
      <ProviderMark kind={kind} name={account.accountName} size={`${size}px`} />
    </span>
  );
}
