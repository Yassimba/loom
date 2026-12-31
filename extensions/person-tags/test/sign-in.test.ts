import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { runInNewContext } from "node:vm";
import { SIGNED_OUT_SCRIPT } from "../notifications/sign-in.ts";

function goes(address: string, framed = false) {
  let to: string | undefined;
  const { hostname, pathname, search } = new URL(address);
  const window: { parent?: unknown } = {};
  window.parent = framed ? {} : window;
  const replace = (url: string) => {
    to = url;
  };
  runInNewContext(SIGNED_OUT_SCRIPT, { window, location: { hostname, pathname, search, replace } });
  return to;
}

describe("a signed-out page", () => {
  it("signs in with Radius at Pi's own address there, and comes back to where it was", () => {
    assert.equal(goes("https://abc.rdtun.com/at/w/1?app=x"), "/_pi-roam/sign-in/radius/#route=%2Fat%2Fw%2F1%3Fapp%3Dx");
  });

  it("stays as it is in Radius's frame, and at any other address", () => {
    assert.equal(goes("https://abc.rdtun.com/", true), undefined);
    for (const other of ["https://mac.example.ts.net/", "http://localhost:8799/", "https://rdtun.com.example.com/"]) assert.equal(goes(other), undefined);
  });
});
