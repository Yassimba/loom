import { createDecipheriv, createECDH, hkdfSync, randomBytes } from "node:crypto";
import type { PushAddress } from "../notifications/contract.ts";

const HOST = "https://jmt17.google.com/fcm/send/";

export function standInForPushService() {
  const real = globalThis.fetch;
  const got: { endpoint: string; body: Buffer }[] = [];
  let status = 201;
  globalThis.fetch = async (url, init) => {
    if (!String(url).startsWith(HOST)) return real(url, init);
    got.push({ endpoint: String(url), body: Buffer.from(init?.body as Uint8Array) });
    return new Response(null, { status });
  };
  return {
    answer: (next: number) => {
      status = next;
    },
    restore: () => {
      globalThis.fetch = real;
    },
    browser(name: string) {
      const keys = createECDH("prime256v1");
      const p256dh = keys.generateKeys("base64url");
      const auth = randomBytes(16);
      const address: PushAddress = { endpoint: HOST + name, p256dh, auth: auth.toString("base64url") };
      const read = (body: Buffer) => {
        const salt = body.subarray(0, 16);
        const sender = body.subarray(21, 86);
        const derive = (key: Buffer, salt: Buffer, info: string | Buffer, length: number) => Buffer.from(hkdfSync("sha256", key, salt, info, length));
        const info = Buffer.concat([Buffer.from("WebPush: info\0"), keys.getPublicKey(), sender]);
        const secret = derive(keys.computeSecret(sender), auth, info, 32);
        const key = derive(secret, salt, "Content-Encoding: aes128gcm\0", 16);
        const decipher = createDecipheriv("aes-128-gcm", key, derive(secret, salt, "Content-Encoding: nonce\0", 12));
        decipher.setAuthTag(body.subarray(-16));
        const text = Buffer.concat([decipher.update(body.subarray(86, -16)), decipher.final()]);
        return JSON.parse(text.subarray(0, -1).toString()).notification as { title: string; body: string; navigate: string; tag: string };
      };
      return { address, shown: () => got.filter(({ endpoint }) => endpoint === address.endpoint).map(({ body }) => read(body)) };
    },
  };
}
