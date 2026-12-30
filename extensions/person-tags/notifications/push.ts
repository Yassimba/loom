import { createCipheriv, createECDH, createHash, createPrivateKey, generateKeyPairSync, hkdfSync, randomBytes, sign } from "node:crypto";
import type { PushAddress } from "./contract.ts";

export type Keys = { publicKey: string; privateKey: string };

export function makeKeys(): Keys {
  const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const { x = "", y = "" } = publicKey.export({ format: "jwk" });
  const point = Buffer.concat([Buffer.of(4), Buffer.from(x, "base64url"), Buffer.from(y, "base64url")]);
  return { publicKey: point.toString("base64url"), privateKey: privateKey.export({ format: "der", type: "pkcs8" }).toString("base64url") };
}

/** Encrypts `text` so that only the browser can read it (RFC 8291). Never reuse `own` or `salt`. */
export function encrypt(text: string, { p256dh, auth }: Omit<PushAddress, "endpoint">, own = newKeys(), salt = randomBytes(16)): Buffer {
  const browserKey = Buffer.from(p256dh, "base64url");
  const ownKey = own.getPublicKey();
  const derive = (key: Buffer, salt: Buffer, info: string | Buffer, length: number) => Buffer.from(hkdfSync("sha256", key, salt, info, length));
  const info = Buffer.concat([Buffer.from("WebPush: info\0"), browserKey, ownKey]);
  const secret = derive(own.computeSecret(browserKey), Buffer.from(auth, "base64url"), info, 32);
  const cipher = createCipheriv(
    "aes-128-gcm",
    derive(secret, salt, "Content-Encoding: aes128gcm\0", 16),
    derive(secret, salt, "Content-Encoding: nonce\0", 12),
  );
  // One record of at most 4096 bytes. The byte 2 at its end marks the last record.
  const header = Buffer.concat([salt, Buffer.of(0, 0, 16, 0, ownKey.length), ownKey]);
  return Buffer.concat([header, cipher.update(text), cipher.update(Buffer.of(2)), cipher.final(), cipher.getAuthTag()]);
}

function newKeys() {
  const keys = createECDH("prime256v1");
  keys.generateKeys();
  return keys;
}

/** Proves to the push service at `audience` who sends (RFC 8292). */
export function authorization({ publicKey, privateKey }: Keys, audience: string): string {
  const part = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const claims = { aud: audience, exp: Math.floor(Date.now() / 1000) + 12 * 60 * 60, sub: "https://github.com/Yassimba/loom" };
  const token = `${part({ typ: "JWT", alg: "ES256" })}.${part(claims)}`;
  const key = createPrivateKey({ key: Buffer.from(privateKey, "base64url"), format: "der", type: "pkcs8" });
  return `vapid t=${token}.${sign("sha256", Buffer.from(token), { key, dsaEncoding: "ieee-p1363" }).toString("base64url")}, k=${publicKey}`;
}

export async function push(address: PushAddress, text: string, tag: string, keys: Keys): Promise<Response> {
  const response = await fetch(address.endpoint, {
    method: "POST",
    headers: {
      Authorization: authorization(keys, new URL(address.endpoint).origin),
      "Content-Encoding": "aes128gcm",
      "Content-Type": "application/octet-stream",
      TTL: String(24 * 60 * 60),
      Urgency: "high",
      // Replaces a waiting message with the same topic.
      Topic: createHash("sha256").update(tag).digest("base64url").slice(0, 32),
    },
    body: new Uint8Array(encrypt(text, address)),
    // A redirect could lead into the owner's network.
    redirect: "manual",
    signal: AbortSignal.timeout(10_000),
  });
  await response.body?.cancel();
  return response;
}
