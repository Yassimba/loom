import { CLAUDE } from "./claude-mark.tsx";
import type { SubscriptionAccount } from "./contract.ts";

/** The colour of an account's logo. Most are drawn in the text's own. */
export function tintOf({ provider }: SubscriptionAccount): string {
  if (provider === "anthropic") return CLAUDE;
  if (provider === "radius") return "var(--semantic-color-logo-symbol-4)";
  return "var(--foreground)";
}
