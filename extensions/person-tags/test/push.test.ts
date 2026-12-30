import assert from "node:assert/strict";
import { createECDH, createPublicKey, verify } from "node:crypto";
import { it } from "node:test";
import { authorization, encrypt, makeKeys } from "../notifications/push.ts";

it("encrypts the example of RFC 8291", () => {
  const own = createECDH("prime256v1");
  own.setPrivateKey("yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw", "base64url");
  const browser = {
    p256dh: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
    auth: "BTBZMqHH6r4Tts7J_aSIgg",
  };
  assert.equal(
    encrypt("When I grow up, I want to be a watermelon", browser, own, Buffer.from("DGv6ra1nlYgDCS1FRnbzlw", "base64url")).toString("base64url"),
    "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN",
  );
});

it("signs for one push service with Pi's own key", () => {
  const keys = makeKeys();
  const [, token = "", key = ""] = /^vapid t=(\S+), k=(\S+)$/.exec(authorization(keys, "https://web.push.apple.com")) ?? [];
  const [header, claims = "", signature = ""] = token.split(".");
  const point = Buffer.from(key, "base64url");
  const jwk = { kty: "EC", crv: "P-256", x: point.subarray(1, 33).toString("base64url"), y: point.subarray(33).toString("base64url") };
  const by = { key: createPublicKey({ key: jwk, format: "jwk" }), dsaEncoding: "ieee-p1363" } as const;
  assert.ok(verify("sha256", Buffer.from(`${header}.${claims}`), by, Buffer.from(signature, "base64url")));
  assert.equal(JSON.parse(Buffer.from(claims, "base64url").toString()).aud, "https://web.push.apple.com");
});
