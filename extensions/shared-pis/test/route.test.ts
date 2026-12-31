import assert from "node:assert/strict";
import { test } from "node:test";
import { constant } from "@earendil-works/pi-roam/v1";
import { SessionModels } from "@earendil-works/pi-roam/v1/providers";
import { type PageHost, route } from "../route.ts";

/** Pi doesn't export this one. */
const ModelProviderModels = { kind: "remote", name: "pi.providers.model-provider-models" };

const LOADING = {
  get value(): never {
    throw Error("loading");
  },
};

/** A page's host that says which Pi answered. It lists `providers` for every session but `loading`. */
const pi = (name: string, providers: string[]) => {
  const hold = (Type: { name: string }, { workspace }: { workspace?: string }) =>
    Type.name === SessionModels.name ? { name, providers: workspace === "loading" ? LOADING : constant(providers) } : { name };
  return { hold, get: hold } as unknown as PageHost;
};
const asked = (host: PageHost, Type: unknown, params: object) => (host.hold as unknown as (...args: unknown[]) => { name: string })(Type, params).name;

test("a shared session's models come from the Pi that listed their provider, and yours stay here", () => {
  const page = pi("mine", ["my-provider"]);
  const theirs = pi("theirs", ["their-provider", "my-provider"]);
  route(page, { places: { "their-session": "o" }, hosts: new Map([["o", theirs]]), routed: false });
  const models = (provider: string) => asked(page, ModelProviderModels, { provider });

  assert.equal(models("their-provider"), "mine");
  assert.equal(asked(page, SessionModels, { workspace: "loading", agents: "own" }), "mine");
  assert.equal(asked(page, SessionModels, { workspace: "my-session", agents: "own" }), "mine");
  assert.equal(asked(page, SessionModels, { workspace: "their-session", agents: "own" }), "theirs");
  assert.equal(models("their-provider"), "theirs");
  assert.equal(models("my-provider"), "mine");
  assert.equal(models("unknown"), "mine");
});
