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
let reads = 0;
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
      (_params, _principal, _admitted, self) => {
        const accounts = self.writable<SubscriptionAccount[]>([]);
        const switches = self.writable(autoSwitch);
        return {
          accounts: self.derive([accounts], ([now]) => now),
          autoSwitch: self.derive([switches], ([now]) => now),
          refresh: async () => {
            reads++;
            accounts.set(servedAccounts);
            return null;
          },
          setAutoSwitch: async ({ on }) => {
            autoSwitch = on;
            switches.set(on);
            return null;
          },
        };
      },
      { admit: () => constant(allow({})) },
    ),
  );
  page.render(<Root />);
  return page;
}

/** The mark of the account's provider: a group is known by its first account. */
const row = (account: SubscriptionAccount) =>
  document.querySelector<HTMLButtonElement>(`[data-subscriptions-rail] [data-subscription-row="${account.providerId}"]`);
/** The marks. The test page draws a plugin's holds twice, on its own and in the frame, so there are two rows of them. */
const marks = () => [
  ...(document.querySelector("[data-coding-sidebar] [data-subscriptions-rail]")?.querySelectorAll<HTMLElement>("[data-subscription-row]") ?? []),
];
const popover = () => document.querySelector<HTMLElement>("[data-subscriptions-popover]");

it("shows nothing in the sidebar while no account reports a limit", async () => {
  await startPage([], SETTINGS);
  await waitFor(() => {
    assert.ok(document.querySelector("[data-subscriptions-rail-checkbox]"));
    assert.ok(reads > 0);
  });
  assert.equal(document.querySelectorAll("[data-subscriptions-rail]").length, 0);
});

it("keeps a mark for each provider above the sidebar's foot, and shows its limits on hover and on a press", async () => {
  const activePage = await startPage([RADIUS_ACCOUNT, COPILOT_ACCOUNT]);
  const line = await waitFor(() => row(COPILOT_ACCOUNT) ?? assert.fail("no mark"));
  assert.equal(line.getAttribute("aria-label"), "GitHub Copilot, 35% used");
  assert.equal(line.querySelector("[data-subscriptions-ring] circle:last-of-type")?.getAttribute("stroke-dasharray"), "35 100");
  assert.ok(row(RADIUS_ACCOUNT)?.querySelector("[data-subscriptions-ring]") === null, "a balance has no limit to fill");
  const foot = document.querySelector("[data-coding-sidebar] [data-coding-rail-foot]");
  assert.ok(foot?.parentElement?.contains(line));

  await activePage.user.hover(line);
  await waitFor(() => assert.match(popover()?.textContent ?? "", /^GitHub Copilot.*resets in.*35%/));
  assert.equal(popover()?.querySelectorAll("[data-subscription-account]").length, 1);
  await activePage.user.hover(document.querySelector("main") ?? document.body);
  await waitFor(() => assert.ok(popover() === null));

  await activePage.user.click(row(RADIUS_ACCOUNT) ?? assert.fail("no mark"));
  await waitFor(() => assert.match(popover()?.textContent ?? "", /Radius Credits.*\$84\.20/));
  await activePage.user.keyboard("{Escape}");
  await waitFor(() => assert.ok(popover() === null));
  await waitFor(() => assert.ok(document.activeElement === row(RADIUS_ACCOUNT)));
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
  const mark = await waitFor(() => marks()[0] ?? assert.fail("no mark"));
  assert.equal(marks().length, 1);
  assert.equal(mark.getAttribute("aria-label"), "me@work.test, 40% used");
  await activePage.user.click(mark);
  await waitFor(() =>
    assert.deepEqual(
      [...(popover()?.querySelectorAll("h3, h4") ?? [])].map(({ textContent }) => textContent),
      ["Anthropic", "me@home.test", "me@work.test"],
    ),
  );
});

it("gives each provider that another plugin reads a mark and a name of its own", async () => {
  const account = (id: string, usedPercent: number): SubscriptionAccount => ({
    ...COPILOT_ACCOUNT,
    providerId: ids.thing(id, ModelProvider),
    thingKind: "pi.providers.compatible" as KindName,
    accountName: id,
    provider: "other",
    usage: {
      plan: null,
      checkedAt: "2026-12-23T16:00:00Z",
      allowed: null,
      limitReached: null,
      windows: [{ limitName: "Budget", meteredFeature: null, kind: "primary", usedPercent, durationSeconds: null, resetsAt: null }],
      details: [{ label: "Spent", value: "$12.34 of $100.00" }],
    },
  });
  const first = account("First gateway", 12.34);
  const activePage = await startPage([first, account("Second gateway", 100)]);
  await waitFor(() =>
    assert.deepEqual(
      marks().map((mark) => mark.getAttribute("aria-label")),
      ["First gateway, 12% used", "Second gateway, 100% used"],
    ),
  );
  await activePage.user.click(row(first) ?? assert.fail("no mark"));
  await waitFor(() => assert.equal(popover()?.querySelector("h3")?.textContent, "First gateway"));
  assert.match(popover()?.textContent ?? "", /First gatewayBudget12% used.*Spent\$12\.34 of \$100\.00$/);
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
      extraUsage: id === "paying",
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
  await waitFor(() => assert.equal(marks().length, 1));
  const withPage = (provider: string) => (
    <>
      <Root />
      {note(provider)}
    </>
  );
  activePage.render(withPage(ids.thing("work", ModelProvider)));
  await waitFor(() => assert.equal(said(), "Claude limit reached. This chat now uses me@work.test"));
  activePage.render(withPage("gone"));
  await waitFor(() => assert.equal(said(), "Claude limit reached. This chat now uses another account"));
});

it("folds into one mark for all, the fullest, when the sidebar is folded or the marks are hidden", async () => {
  const activePage = await startPage([RADIUS_ACCOUNT, COPILOT_ACCOUNT]);
  await waitFor(() => assert.equal(marks().length, 2));
  const collapse = document.querySelector<HTMLElement>("[data-coding-rail-collapse]");
  assert.ok(collapse);
  await activePage.user.click(collapse);
  await waitFor(() => {
    assert.equal(marks().length, 1);
    assert.equal(marks()[0]?.getAttribute("aria-label"), "GitHub Copilot, 35% used");
  });
  await activePage.user.click(collapse);
  await waitFor(() => assert.equal(marks().length, 2));

  openModalRoute(MeModalRoute, ["preferences"]);
  await activePage.user.click(await waitFor(() => document.querySelector("[data-subscriptions-rail-checkbox]") ?? assert.fail("no setting")));
  history.back();
  await waitFor(() => assert.equal(marks().length, 1));
  await activePage.user.click(marks()[0] ?? assert.fail("no mark"));
  await waitFor(() => assert.equal(popover()?.querySelectorAll("[data-subscription-account]").length, 2));
  await activePage.user.click(popover()?.querySelector("[data-subscriptions-pop-toggle]") ?? assert.fail("no way back"));
  await waitFor(() => assert.equal(marks().length, 2));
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
    assert.ok(drawer?.querySelector("[data-subscriptions-rail]"));
  });
});

it("links a ChatGPT sign-in to its usage page without a false error", async () => {
  const openai: SubscriptionAccount = {
    providerId: ids.thing("openai", ModelProvider),
    provider: "openai",
    accountName: "OpenAI",
    usage: null,
    usageUrl: "https://chatgpt.com/settings/usage",
    error: null,
    stale: false,
  };
  const activePage = await startPage([openai]);
  const line = await waitFor(() => {
    const button = row(openai);
    assert.ok(button);
    return button;
  });
  assert.doesNotMatch(line.textContent, /%/);
  await activePage.user.click(line);
  await waitFor(() => assert.equal(popover()?.querySelector("a")?.href, "https://chatgpt.com/settings/usage"));
});

it("drops an account that stopped reporting", async () => {
  const activePage = await startPage([RADIUS_ACCOUNT, COPILOT_ACCOUNT]);
  await activePage.user.click(await waitFor(() => row(RADIUS_ACCOUNT) ?? assert.fail("no mark")));
  servedAccounts = [RADIUS_ACCOUNT];
  await activePage.user.click(await waitFor(() => popover()?.querySelector("[data-subscriptions-refresh]") ?? assert.fail("no refresh")));
  await waitFor(() => assert.ok(row(COPILOT_ACCOUNT) === null));
  assert.ok(row(RADIUS_ACCOUNT));
});
