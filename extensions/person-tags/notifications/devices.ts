import {
  bool,
  type Ctx,
  type FacetHost,
  map,
  obj,
  opt,
  type PersonId,
  type PiRoamPrincipal,
  reportWarning,
  type SignInId,
  type Static,
  str,
} from "@earendil-works/pi-roam/v1";
import { Things } from "@earendil-works/pi-roam/v1/server";
import { SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import { personTags } from "../plugin.ts";
import { Device, Devices } from "./contract.ts";
import { makeKeys, push } from "./push.ts";
import { standardSound } from "./sounds.ts";

const keptSchema = obj({ publicKey: str(), privateKey: str(), devices: map(Device), computer: bool(), sound: opt(str()), tagSound: opt(str()) });
export const Kept = personTags.document("devices", {
  version: 2,
  schema: keptSchema,
  migrate: (old) => old as Static<typeof keptSchema>,
  initial: () => ({ publicKey: "", privateKey: "", devices: {}, computer: true }),
  persist: true,
  checkpointWhen: () => true,
});

const TITLE_MAX = 150;
const BODY_MAX = 400;
const cut = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1).toWellFormed()}…` : text);

export function serveDevices(host: FacetHost<PiRoamPrincipal>) {
  host.serve(Devices, (_params, self) => {
    const kept = self.document(Kept);
    const things = self.get(Things, {});
    const owner = self.writable("");
    self.onLive(async (ctx) => {
      owner.set(await things.owner({}, ctx));
      if (!kept.value.publicKey) await kept.change((draft) => void Object.assign(draft, makeKeys()), ctx);
    });
    const remove = (signIns: readonly SignInId[], ctx: Ctx) =>
      kept.change((draft) => {
        for (const signIn of signIns) delete draft.devices[signIn];
      }, ctx);
    return {
      key: self.derive([kept], ([{ publicKey }]) => publicKey),
      all: self.derive([kept], ([{ devices }]) => devices),
      computer: self.derive([owner, kept], ([owner, { computer, sound = standardSound(process.platform), tagSound = "" }]) => ({
        owner,
        on: computer,
        sound,
        tagSound,
      })),
      setComputer: async ({ on, sound, tagSound }, ctx) => {
        await kept.change((draft) => {
          if (on !== undefined) draft.computer = on;
          if (sound !== undefined) draft.sound = sound;
          if (tagSound !== undefined) draft.tagSound = tagSound;
        }, ctx);
        return null;
      },
      put: async ({ signIn, device }, ctx) => {
        await kept.change((draft) => {
          for (const [other, { address }] of Object.entries(draft.devices)) if (address.endpoint === device.address.endpoint) delete draft.devices[other];
          draft.devices[signIn] = device;
        }, ctx);
        return null;
      },
      remove: async ({ signIns }, ctx) => {
        await remove(signIns, ctx);
        return null;
      },
      send: async ({ signIn, title, body, path, tag }, ctx) => {
        const { devices, publicKey, privateKey } = kept.value;
        const device = devices[signIn];
        if (!device) return "gone";
        if (await isSignedIn(device.person, signIn, ctx)) {
          // Apple's browsers show this format themselves. In others, the background script reads it.
          const notification = { title: cut(title, TITLE_MAX), body: cut(body, BODY_MAX), navigate: device.origin + path, tag };
          try {
            const { ok, status } = await push(device.address, JSON.stringify({ web_push: 8030, notification }), tag, { publicKey, privateKey });
            if (ok) return "sent";
            if (status !== 404 && status !== 410) throw Error(`HTTP ${status}`);
          } catch (error) {
            reportWarning(`person-tags: the push service refused a message: ${error}`, ctx);
            return "failed";
          }
        }
        await remove([signIn], ctx);
        return "gone";
      },
    };
  });
}

async function isSignedIn(person: PersonId, signIn: SignInId, ctx: Ctx) {
  const signIns = await ctx.get(SignIns, {});
  for (let after: string | undefined; ; ) {
    const { items, next } = await signIns.rows.ofPersonByLastUse.page({ person }, 200, ctx, { after });
    if (items.some((row) => row.signIn === signIn)) return true;
    if (!next) return false;
    after = next;
  }
}
