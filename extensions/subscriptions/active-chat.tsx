// Which provider the chat in view talks to, so the gauge can show that one.
import type { SessionId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import type { ProviderId } from "@earendil-works/pi-roam/v1/providers";
import { ConversationChoice } from "@earendil-works/pi-roam/v1/sessions";
import { useHeld } from "@earendil-works/pi-roam/v1/web";
import { useMainConversation, usePaneConversations } from "@earendil-works/pi-roam/v1/web/sessions";
import { useEffect, useMemo, useState } from "react";
import type { SubscriptionAccount } from "./contract.ts";

const CHOICE_MODEL = ["model"] as const;

/** Reads the `(ProviderLabel)` text rendered inside the active composer's `ModelPicker` (Start screen or optimistic pick). */
function readActiveComposerProviderLabel(): string | undefined {
  const nameEl =
    document.querySelector<HTMLElement>("[data-focused] [data-composer-root] [data-providers-name]") ??
    document.querySelector<HTMLElement>("main [data-composer-root] [data-providers-name]") ??
    document.querySelector<HTMLElement>("[data-composer-root] [data-providers-name]");
  const siblingText = nameEl?.nextElementSibling?.textContent?.trim();
  if (!siblingText) return undefined;
  const match = /^\((.+)\)$/.exec(siblingText);
  return match?.[1]?.trim() || undefined;
}

/** Reads the focused pane's title inside an active Coding session (so focused subagent tabs resolve their own model). */
function readFocusedSessionPaneTitle(): string | undefined {
  return document.querySelector<HTMLElement>("[data-coding-session] [data-focused] [data-active] [data-pane-title]")?.textContent?.trim();
}

interface ActiveChatContext {
  readonly session: SessionId | undefined;
  readonly focusedPaneTitle: string | undefined;
  readonly pickerProviderLabel: string | undefined;
}

function readDomChatContext(): ActiveChatContext {
  const rawSession = document.querySelector<HTMLElement>("[data-coding-session]")?.dataset.codingSession?.trim();
  return {
    session: rawSession ? (rawSession as SessionId) : undefined,
    focusedPaneTitle: readFocusedSessionPaneTitle(),
    pickerProviderLabel: readActiveComposerProviderLabel(),
  };
}

export function useDomChatContext(): ActiveChatContext {
  const [ctx, setCtx] = useState<ActiveChatContext>(readDomChatContext);

  useEffect(() => {
    let queued = false;
    const sync = () => {
      if (queued) return;
      queued = true;
      queueMicrotask(() => {
        queued = false;
        const next = readDomChatContext();
        setCtx((prev) =>
          prev.session === next.session && prev.focusedPaneTitle === next.focusedPaneTitle && prev.pickerProviderLabel === next.pickerProviderLabel
            ? prev
            : next,
        );
      });
    };
    const observer = new MutationObserver(sync);
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ["data-coding-session", "data-focused", "data-active"],
    });
    return () => observer.disconnect();
  }, []);

  return ctx;
}

/** Resolves the live `ProviderId` selected in an active Coding session (main chat or focused subagent chat). */
export function SessionActiveProviderProbe({
  session,
  focusedPaneTitle,
  onProvider,
}: {
  readonly session: SessionId;
  readonly focusedPaneTitle: string | undefined;
  readonly onProvider: (providerId: ProviderId | undefined) => void;
}) {
  const mainHold = useMainConversation(session);
  const panesHold = usePaneConversations(session);

  const activeConversation = useMemo<ConversationKey | undefined>(() => {
    if (panesHold.kind === "ready" && focusedPaneTitle) {
      const sub = panesHold.conversations.find((c) => c.kind === "subagent" && c.name === focusedPaneTitle);
      if (sub) return sub.conversation;
    }
    return mainHold.kind === "ready" ? mainHold.main : undefined;
  }, [panesHold, focusedPaneTitle, mainHold]);

  const choiceHold = useHeld(ConversationChoice, activeConversation !== undefined ? { session, conversation: activeConversation } : undefined, CHOICE_MODEL);
  const providerId = choiceHold.kind === "ready" ? (choiceHold.held.data.model?.provider ?? undefined) : undefined;

  useEffect(() => {
    onProvider(providerId);
  }, [providerId, onProvider]);

  return null;
}

export function selectFeaturedAccount(
  accounts: readonly SubscriptionAccount[],
  activeProviderId: ProviderId | undefined,
  pickerProviderLabel: string | undefined,
): SubscriptionAccount | undefined {
  if (activeProviderId !== undefined) return accounts.find((a) => a.providerId === activeProviderId);
  if (!pickerProviderLabel) return accounts[0];
  // The start screen shows the provider row name, not a generic provider type.
  const matches = accounts.filter((account) => account.accountName === pickerProviderLabel);
  return matches.length === 1 ? matches[0] : undefined;
}

export function orderAccountsByActive(accounts: readonly SubscriptionAccount[], activeAccountId: ProviderId | undefined): readonly SubscriptionAccount[] {
  if (!activeAccountId) return accounts;
  const match = accounts.find((a) => a.providerId === activeAccountId);
  if (!match) return accounts;
  return [match, ...accounts.filter((a) => a.providerId !== activeAccountId)];
}
