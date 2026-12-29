import assert from "node:assert/strict";
import { it } from "node:test";
import { allow, constant, type KindName } from "@earendil-works/pi-roam/v1";
import { ModelProvider } from "@earendil-works/pi-roam/v1/providers";
import { DESKTOP, ids, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { type ComponentPageOptions, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { useRegistry } from "@earendil-works/pi-roam/v1/web";
import { MeModalRoute } from "@earendil-works/pi-roam/v1/web/chrome";
import { openModalRoute, PageRoot } from "@earendil-works/pi-roam/v1/web/kit";
import { waitFor } from "@testing-library/dom";
import { selectFeaturedAccount } from "../active-chat.tsx";
import { RailPanelPreference, type SubscriptionAccount, Subscriptions } from "../contract.ts";
import { SwitchedNote } from "../switched-note.tsx";
import { prefer, standInFor } from "./stand-ins.ts";

const copilotId = ids.thing("copilot", ModelProvider);
const radiusId = ids.thing("radius", ModelProvider);

const COPILOT_ACCOUNT: SubscriptionAccount = {
  providerId: copilotId,
  thingKind: "pi.providers.github-copilot" as KindName,
  accountName: "GitHub Copilot",
  provider: "github-copilot",
  stale: false,
  error: null,
  usage: {
    plan: "individual_pro",
    checkedAt: "2026-12-23T16:00:00Z",
    allowed: true,
    limitReached: false,
    windows: [
      {
        limitName: "Premium requests",
        meteredFeature: null,
        kind: "primary",
        usedPercent: 35,
        durationSeconds: 2_592_000,
        resetsAt: "2027-01-01T00:00:00Z",
      },
    ],
  },
};

const RADIUS_ACCOUNT: SubscriptionAccount = {
  providerId: radiusId,
  thingKind: "pi.providers.radius" as KindName,
  accountName: "Radius Credits",
  provider: "radius",
  stale: false,
  error: null,
  usage: {
    plan: null,
    checkedAt: "2026-12-23T16:00:00Z",
    allowed: null,
    limitReached: null,
    windows: [],
    balance: { currency: "USD", available: 84.2, monthSpend: 15.8 },
  },
};

function Root() {
  const Page = useRegistry(PageRoot);
  return Page === undefined ? null : <Page />;
}

const SETTINGS = "/?modal=pi.chrome.me/preferences";

let servedAccounts: SubscriptionAccount[] = [];
let listCalls = 0;
let autoSwitch = false;

async function startPage(accounts: SubscriptionAccount[], address = "/", viewport: ComponentPageOptions["viewport"] = DESKTOP) {
  servedAccounts = accounts;
  const page = await componentPage({
    as: "owner",
    address,
    // Without the welcome of a new Pi, which would cover the page.
    builtIns: ["things", "chrome", "commands", "preferences", "providers", "sessions", "transcript", "mentions", "layout", "coding"],
    viewport,
  });
  await prefer(page, RailPanelPreference, true);
  await standInFor(page, [Subscriptions], (host) =>
    host.serve(
      Subscriptions,
      () => ({
        list: async ({ providerId }) => {
          listCalls++;
          return {
            autoSwitch,
            accounts: providerId === undefined ? servedAccounts : servedAccounts.filter((each) => each.providerId === providerId),
          };
        },
        setAutoSwitch: async ({ on }) => {
          autoSwitch = on;
          return null;
        },
      }),
      { admit: () => constant(allow({})) },
    ),
  );
  page.render(<Root />);
  return page;
}

/** The mark of the account's provider: a group is known by its first account. */
const row = (account: SubscriptionAccount) =>
  document.querySelector<HTMLButtonElement>(`[data-subscriptions-rail] [data-subscription-row="${account.providerId}"]`);
const gauge = () => document.querySelector<HTMLButtonElement>("[data-coding-sidebar] [data-subscriptions-foot-gauge]");
const tooltip = () => document.querySelector<HTMLElement>("[data-subscriptions-tooltip]");
const popover = () => document.querySelector<HTMLElement>("[data-subscriptions-popover]");

/** Stands in for the composer's model picker, whose provider the gauge follows. */
function pickCopilot(): HTMLElement {
  const composer = document.createElement("div");
  composer.setAttribute("data-focused", "");
  composer.innerHTML = `<div data-composer-root=""><span><span data-providers-name="">Claude Sonnet</span><span>(GitHub Copilot)</span></span></div>`;
  document.body.append(composer);
  return composer;
}

it("shows nothing in the sidebar while no account reports a limit", async () => {
  await startPage([], SETTINGS);
  await waitFor(() => {
    assert.ok(document.querySelector("[data-subscriptions-rail-checkbox]"));
    assert.equal(listCalls, 1);
  });
  assert.equal(document.querySelectorAll("[data-subscriptions-rail], [data-subscriptions-foot-gauge]").length, 0);
});

it("keeps a mark for each account above the sidebar's foot, with its limits on hover and the rest on a press", async () => {
  const activePage = await startPage([RADIUS_ACCOUNT, COPILOT_ACCOUNT]);
  const hovered = async (account: SubscriptionAccount, says: RegExp) => {
    await activePage.user.hover(await waitFor(() => row(account) ?? assert.fail("no mark")));
    await waitFor(() => assert.match(tooltip()?.textContent ?? "", says));
  };
  await hovered(COPILOT_ACCOUNT, /^GitHub Copilot.*resets in.*35%/);
  await hovered(RADIUS_ACCOUNT, /Radius Credits.*\$84\.20/);
  assert.equal(row(COPILOT_ACCOUNT)?.getAttribute("aria-label"), "GitHub Copilot, 35% used");
  const fill = row(COPILOT_ACCOUNT)?.querySelector("[data-subscriptions-ring] circle:last-of-type");
  assert.equal(fill?.getAttribute("stroke-dasharray"), "35 100");
  assert.ok(row(RADIUS_ACCOUNT)?.querySelector("[data-subscriptions-ring]") === null, "a balance has no limit to fill");
  const dock = document.querySelector<HTMLElement>("[data-coding-sidebar] [data-rcarmo-rail-dock]");
  assert.ok(dock?.nextElementSibling === document.querySelector("[data-coding-sidebar] [data-coding-rail-foot]"));
  assert.equal(dock?.querySelector<HTMLElement>('[data-rcarmo-rail-slot="subscriptions"]')?.style.order, "10");
  assert.ok(gauge() === null, "the lines and the gauge never show at once");

  const line = row(COPILOT_ACCOUNT);
  assert.ok(line);
  await activePage.user.click(line);
  await waitFor(() => {
    assert.match(popover()?.textContent ?? "", /35%/);
    assert.equal(popover()?.querySelectorAll("[data-subscription-account]").length, 1);
    assert.ok(tooltip() === null, "the tooltip gives way to the popover");
  });
  await activePage.user.keyboard("{Escape}");
  await waitFor(() => assert.ok(popover() === null));
  await waitFor(() => assert.ok(document.activeElement === line));
});

it("gives a provider one mark, and tells its accounts apart by email", async () => {
  const account = (id: string, email: string, usedPercent: number): SubscriptionAccount => ({
    ...COPILOT_ACCOUNT,
    providerId: ids.thing(id, ModelProvider),
    thingKind: "pi.providers.anthropic" as KindName,
    accountName: "Anthropic",
    provider: "anthropic",
    email,
    usage: COPILOT_ACCOUNT.usage && { ...COPILOT_ACCOUNT.usage, windows: COPILOT_ACCOUNT.usage.windows.map((limit) => ({ ...limit, usedPercent })) },
  });
  const activePage = await startPage([account("home", "me@home.test", 5), account("work", "me@work.test", 40)]);
  const mark = await waitFor(() => document.querySelector<HTMLElement>("[data-subscription-row]") ?? assert.fail("no mark"));
  assert.equal(document.querySelectorAll("[data-subscription-row]").length, 1);
  assert.equal(mark.getAttribute("aria-label"), "me@work.test, 40% used");
  await activePage.user.click(mark);
  await waitFor(() =>
    assert.deepEqual(
      [...(popover()?.querySelectorAll("h3, h4") ?? [])].map(({ textContent }) => textContent),
      ["Anthropic", "me@home.test", "me@work.test"],
    ),
  );
});

it("switches Claude accounts at a limit only once an owner says so, and offers it where it would have helped", async () => {
  const claude = (id: string, usedPercent: number): SubscriptionAccount => ({
    ...COPILOT_ACCOUNT,
    providerId: ids.thing(id, ModelProvider),
    thingKind: "pi.providers.anthropic" as KindName,
    accountName: id,
    provider: "anthropic",
    usage: COPILOT_ACCOUNT.usage && {
      ...COPILOT_ACCOUNT.usage,
      windows: COPILOT_ACCOUNT.usage.windows.map((limit) => ({ ...limit, usedPercent })),
      details: [{ label: "Extra usage", value: id === "paying" ? "On" : "Off" }],
    },
  });
  autoSwitch = false;
  const full = claude("full", 100);
  const activePage = await startPage([full, claude("paying", 5), COPILOT_ACCOUNT]);
  const offer = () => popover()?.querySelector<HTMLElement>("[data-subscriptions-offer-switch]");
  await activePage.user.click(await waitFor(() => row(COPILOT_ACCOUNT) ?? assert.fail("no mark")));
  await waitFor(() => assert.ok(popover()));
  assert.ok(!offer(), "another provider's limit has nothing to do with it");
  await activePage.user.keyboard("{Escape}");
  await waitFor(() => assert.ok(popover() === null));
  await activePage.user.click(row(full) ?? assert.fail("no mark"));
  await activePage.user.click(await waitFor(() => offer() ?? assert.fail("no offer")));
  const setting = () => document.querySelector<HTMLElement>("[data-subscriptions-auto-switch]");
  const control = await waitFor(() => setting() ?? assert.fail("no setting"));
  assert.match(control.closest("li")?.textContent ?? "", /Skips paying,/);
  await activePage.user.click(control);
  await waitFor(() => assert.equal(autoSwitch, true));
});

it("says in the chat which account it went on with, by the name it has in the sidebar", async () => {
  const claude = { ...COPILOT_ACCOUNT, provider: "anthropic", accountName: "Anthropic" } as const;
  const activePage = await startPage([
    { ...claude, providerId: ids.thing("home", ModelProvider), email: "me@home.test" },
    { ...claude, providerId: ids.thing("work", ModelProvider), email: "me@work.test" },
  ]);
  const note = (provider: string) => (
    <SwitchedNote committed={undefined} conversation={"main" as never} entry={{ kind: "note", data: { provider } } as never} session={"session" as never} />
  );
  const said = () => document.querySelector("[data-subscriptions-switched]")?.textContent;
  activePage.render(note(ids.thing("work", ModelProvider)));
  await waitFor(() => assert.equal(said(), "Claude limit reached. This chat now uses me@work.test"));
  activePage.render(note("gone"));
  await waitFor(() => assert.equal(said(), "Claude limit reached. This chat now uses another account"));
});

it("folds into a gauge that follows the chat's provider when the sidebar is folded or the lines are hidden", async () => {
  const activePage = await startPage([RADIUS_ACCOUNT, COPILOT_ACCOUNT]);
  const composer = pickCopilot();
  try {
    await waitFor(() => assert.ok(row(COPILOT_ACCOUNT)));
    const collapse = document.querySelector<HTMLElement>("[data-coding-rail-collapse]");
    assert.ok(collapse);
    await activePage.user.click(collapse);
    await waitFor(() => {
      assert.ok(row(COPILOT_ACCOUNT) === null);
      assert.equal(gauge()?.dataset.subscriptionsFootGauge, copilotId);
      assert.match(gauge()?.getAttribute("aria-label") ?? "", /GitHub Copilot, 35% used/);
    });
    await activePage.user.click(collapse);
    await waitFor(() => assert.ok(gauge() === null));

    openModalRoute(MeModalRoute, ["preferences"]);
    await activePage.user.click(await waitFor(() => document.querySelector("[data-subscriptions-rail-checkbox]") ?? assert.fail("no setting")));
    history.back();
    const ring = await waitFor(() => {
      assert.ok(document.querySelector("[data-subscriptions-rail]") === null);
      const button = gauge();
      assert.ok(button);
      return button;
    });
    await activePage.user.click(ring);
    await waitFor(() => {
      const shown = [...(popover()?.querySelectorAll<HTMLElement>("[data-subscription-account]") ?? [])];
      assert.deepEqual(
        shown.map((each) => each.dataset.subscriptionAccount),
        [copilotId, radiusId],
        "the chat's own provider comes first",
      );
    });
    const show = popover()?.querySelector<HTMLElement>("[data-subscriptions-pop-toggle]");
    assert.ok(show);
    await activePage.user.click(show);
    await waitFor(() => assert.ok(document.querySelector("[data-subscriptions-rail]")));
  } finally {
    composer.remove();
  }
});

it("stands in the phone's drawer too", async () => {
  const activePage = await startPage([COPILOT_ACCOUNT], "/", PHONE);
  const openRail = await waitFor(() => {
    const trigger = document.querySelector<HTMLElement>("[data-coding-rail-open]");
    assert.ok(trigger);
    return trigger;
  });
  await activePage.user.click(openRail);
  await waitFor(() => {
    const drawer = document.querySelector<HTMLElement>("[data-coding-drawer]");
    assert.equal(drawer?.querySelectorAll("[data-subscriptions-rail]").length, 1);
  });
});

it("links a ChatGPT sign-in to its usage page without a false error", async () => {
  const openai: SubscriptionAccount = {
    providerId: ids.thing("openai", ModelProvider),
    provider: "openai",
    accountName: "OpenAI",
    usage: null,
    error: null,
    stale: false,
  };
  const activePage = await startPage([openai]);
  const line = await waitFor(() => {
    const button = row(openai);
    assert.ok(button);
    return button;
  });
  assert.doesNotMatch(line.textContent, /Unavailable|%/);
  await activePage.user.click(line);
  await waitFor(() => assert.equal(popover()?.querySelector("a")?.href, "https://chatgpt.com/settings/usage"));
});

it("does not assign a known unmetered provider or ambiguous picker label another account's quota", () => {
  const other = { ...COPILOT_ACCOUNT, providerId: ids.thing("other", ModelProvider) };
  const accounts = [RADIUS_ACCOUNT, COPILOT_ACCOUNT, other];
  assert.equal(selectFeaturedAccount(accounts, ids.thing("unmetered", ModelProvider), "Radius Credits"), undefined);
  assert.equal(selectFeaturedAccount(accounts, undefined, "GitHub Copilot"), undefined);
  assert.equal(selectFeaturedAccount(accounts, other.providerId, "Radius Credits"), other);
});

it("matches the start-screen picker by unique account name, never a generic provider label", () => {
  const work: SubscriptionAccount = {
    ...COPILOT_ACCOUNT,
    providerId: ids.thing("work", ModelProvider),
    provider: "openai-codex",
    thingKind: "pi.providers.openai-codex" as KindName,
    accountName: "Work",
  };
  assert.equal(selectFeaturedAccount([work], undefined, "OpenAI Codex"), undefined);
  assert.equal(selectFeaturedAccount([work], undefined, "Work"), work);
});

it("drops an account that stopped reporting and never shows another's limits as the chat's own", async () => {
  const activePage = await startPage([RADIUS_ACCOUNT, COPILOT_ACCOUNT]);
  await waitFor(() => assert.ok(row(COPILOT_ACCOUNT)));
  servedAccounts = [RADIUS_ACCOUNT];
  const composer = pickCopilot();
  try {
    await waitFor(() => {
      assert.ok(row(COPILOT_ACCOUNT) === null);
      assert.ok(row(RADIUS_ACCOUNT));
    });
    const collapse = document.querySelector<HTMLElement>("[data-coding-rail-collapse]");
    assert.ok(collapse);
    await activePage.user.click(collapse);
    await waitFor(() => assert.equal(gauge()?.getAttribute("aria-label"), "Subscriptions"));
  } finally {
    composer.remove();
  }
});
