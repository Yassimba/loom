import {
  allow,
  type Context,
  type Ctx,
  constant,
  contribute,
  deny,
  type FacetHost,
  forbidden,
  invalid,
  type PersonId,
  type PiRoamPrincipal,
  RequestInbox,
  type RequestView,
  reportError,
  type SignInId,
  sleep,
  until,
  withCancel,
} from "@earendil-works/pi-roam/v1";
import { Http, PageHeadScripts, PersonsRemoved, ServerRuntime, Things } from "@earendil-works/pi-roam/v1/server";
import { Preferences } from "@earendil-works/pi-roam/v1/server/preferences";
import { Tagged, TaggedElsewhere } from "../contract.ts";
import { messages } from "../messages.ts";
import { personTags } from "../plugin.ts";
import { serveBells } from "./bells.ts";
import { Level, Muted, PausedUntil } from "./choices.ts";
import { Devices, Looking, MyDevices } from "./contract.ts";
import { serveDevices } from "./devices.ts";
import { notify } from "./notify.ts";
import { SIGNED_OUT_SCRIPT } from "./sign-in.ts";
import { soundsOn } from "./sounds.ts";
import { teller } from "./tell.ts";
import { WORKER_PATH } from "./worker-path.ts";
import { WORKER_SCRIPT } from "./worker-script.ts";

const RETRY_MS = 15_000;

function checkSound(sound: string) {
  if (!soundsOn(process.platform).includes(sound)) throw invalid("args", "person-tags: not a sound on this computer");
}

async function sample(text: string, sound: string) {
  try {
    await notify("Pi Roam", text, sound);
  } catch (error) {
    throw invalid("args", `person-tags: can't show the notification: ${error}`, { message: messages.message("computerFailed") });
  }
  return null;
}

export function serveNotifications(host: FacetHost<PiRoamPrincipal>) {
  contribute(host, personTags.id("signed-out"), (self) => self.contribute(PageHeadScripts, { source: SIGNED_OUT_SCRIPT, when: "signedOut" }));
  contribute(host, personTags.id("preferences"), (self) => self.contribute(Preferences, [Level, PausedUntil, Muted]));
  serveDevices(host);
  serveBells(host);

  const person = (principal: PiRoamPrincipal) =>
    principal.kind === "person" ? allow({ person: principal.person }) : deny("person-tags: only people can get notifications");
  host.serve(Looking, () => ({}), { admit: (_params, principal) => constant(person(principal)) });
  host.serve(
    MyDevices,
    (_params, _principal, { person }, self) => {
      const devices = self.get(Devices, {});
      const onlyOwner = () => {
        if (devices.computer.value.owner !== person) throw forbidden("person-tags: only the owner can change the notifications on the computer Pi runs on");
      };
      return {
        key: devices.key,
        computer: self.derive([devices.computer], ([{ owner, on }]) => (owner === person ? on : null)),
        sound: self.derive([devices.computer], ([{ owner, sound, tagSound }]) =>
          owner === person ? { picked: sound, tag: tagSound, all: soundsOn(process.platform) } : null,
        ),
        on: self.derive([devices.all], ([all]) => Object.keys(all).filter((signIn) => all[signIn]?.person === person) as SignInId[]),
        turnOn: async (address, ctx) => {
          if (!ctx.admittedOrigin) throw forbidden("person-tags: turn on notifications from a browser page");
          return devices.put({ signIn: signInOf(ctx.principal), device: { person, origin: ctx.admittedOrigin, address } }, ctx);
        },
        turnOff: (_args, ctx) => devices.remove({ signIns: [signInOf(ctx.principal)] }, ctx),
        setComputer: async ({ on }, ctx) => {
          onlyOwner();
          return devices.setComputer({ on }, ctx);
        },
        setSound: async ({ sound }, ctx) => {
          onlyOwner();
          checkSound(sound);
          await devices.setComputer({ sound }, ctx);
          return sample("Your notifications sound like this.", sound);
        },
        setTagSound: async ({ sound }, ctx) => {
          onlyOwner();
          if (sound) checkSound(sound);
          await devices.setComputer({ tagSound: sound }, ctx);
          return sample("When someone tags you, it sounds like this.", sound || devices.computer.value.sound);
        },
        test: async (_args, ctx) => {
          const test = { title: "Pi Roam", body: "Notifications work on this device.", path: "/", tag: "test" };
          if ((await devices.send({ signIn: signInOf(ctx.principal), ...test }, ctx)) !== "sent")
            throw invalid("args", "person-tags: can't send the test", { message: messages.message("testFailed") });
          return null;
        },
      };
    },
    { admit: (_params, principal) => constant(person(principal)) },
  );

  contribute(host, personTags.id("worker-script"), (self) => {
    const script = new TextEncoder().encode(WORKER_SCRIPT);
    self.contribute(Http, {
      routes: {
        [`GET ${WORKER_PATH}`]: {
          // Public, because the browser fetches it without the page's sign-in.
          public: true,
          handler: async () => ({
            kind: "bytes",
            mime: "text/javascript; charset=utf-8",
            size: script.length,
            read: async (offset, length) => script.slice(offset, offset + length),
            // As a download, because Pi Roam sandboxes inline files, and a sandbox blocks background scripts.
            download: "worker.js",
            headers: { "Cache-Control": "no-cache" },
          }),
        },
      },
    });
  });

  contribute(host, personTags.id("watcher"), (self) => {
    const runtime = self.registry(ServerRuntime);
    const things = self.get(Things, {});
    const devices = self.get(Devices, {});
    const tell = teller(host, self);
    const devicesOf = (persons: readonly PersonId[]) =>
      Object.entries(devices.all.value).flatMap(([signIn, { person }]) => (persons.includes(person) ? [signIn as SignInId] : []));
    self.contribute(PersonsRemoved, async (persons, ctx) => void (await devices.remove({ signIns: devicesOf(persons) }, ctx)));

    self.onLive(async (ctx) => {
      const owner = await things.owner({}, ctx);
      const tellOf = (person: PersonId, { request, type, workspace, description, why, asker }: RequestView) =>
        tell(
          person,
          {
            workspace,
            title: description,
            body: why || asker,
            path: `/-/~inbox/${request}?app=pi.coding.app`,
            tag: request,
            kind: type === Tagged.name || type === TaggedElsewhere.name ? "tag" : "needed",
          },
          ctx,
        );

      const following = new Map<PersonId, () => void>();
      for (;;) {
        const { value } = devices.all;
        const people = new Set([owner, ...Object.values(value).map(({ person }) => person)]);
        for (const [person, stop] of following) if (!people.has(person) && following.delete(person)) stop();
        for (const person of people) {
          if (following.has(person)) continue;
          const { context, cancel } = withCancel(ctx);
          following.set(person, cancel);
          void follow(person, (item) => void tellOf(person, item), context);
        }
        await until(devices.all, (now) => now !== value, ctx);
      }
    });

    async function follow(person: PersonId, found: (item: RequestView) => void, ctx: Context) {
      let known: Set<string> | undefined;
      const read = async (as: Ctx<PiRoamPrincipal>) => {
        const inbox = await as.get(RequestInbox, {});
        for (let revision: unknown; ; ) {
          revision = await until(inbox.revision, (now) => now !== revision, as);
          const { rows } = await inbox.actionablePage({ limit: 100 }, as);
          const before = known;
          known = new Set(rows.map(({ request }) => request));
          for (const row of rows) if (before && !before.has(row.request)) found(row);
        }
      };
      while (!ctx.abortSignal?.aborted) {
        try {
          // Read as the person, because Pi shows an Inbox to nobody else.
          await runtime.value.host.root(read, ctx, { principal: { kind: "person", person, name: "" } });
        } catch (error) {
          if (ctx.abortSignal?.aborted) return;
          reportError("person-tags: can't read an Inbox", error, ctx);
          await sleep(RETRY_MS, ctx).catch(() => {});
        }
      }
    }
  });
}

function signInOf(principal: PiRoamPrincipal | undefined): SignInId {
  if (principal?.kind !== "person" || !principal.signIn) throw forbidden("person-tags: sign in to get notifications");
  return principal.signIn;
}
