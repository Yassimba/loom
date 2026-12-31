import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { accountsOf, FAVORITES_MAX, favoritesOf, found, modelsOf, runsAt, shortName, starred, startLevel, withLevel } from "../models.ts";

const info = (name: string, thinkingLevels = ["low", "medium", "high"]) => ({
  model: name.toLowerCase().replaceAll(" ", "-"),
  name,
  reasoning: true,
  thinkingLevels,
});
const row = (provider: string, name: string, models: ReturnType<typeof info>[], providerName = name) => ({ provider, name, providerName, models });
const MODELS = modelsOf(
  [
    row("3", "OpenAI", [info("GPT-5.10"), info("GPT-5.2")]),
    row("2", "Anthropic", [info("Opus 5.6")]),
    row("1", "Anthropic", [info("Opus 5.6"), info("Fable 5.2")]),
    row("0", "Empty", []),
  ],
  () => undefined,
);
const NONE = { favorites: [], levels: {} };

describe("the model picker's rules", () => {
  it("numbers accounts with the same name by age, and leaves out those without models", () => {
    assert.deepEqual(
      accountsOf(MODELS).map(({ label, badge }) => [label, badge]),
      [
        ["Anthropic (1)", 1],
        ["Anthropic (2)", 2],
        ["OpenAI", undefined],
      ],
    );
    assert.deepEqual(
      MODELS.map((model) => model.key),
      ["1/fable-5.2", "1/opus-5.6", "2/opus-5.6", "3/gpt-5.2", "3/gpt-5.10"],
    );
  });

  it("finds models by name, id and account", () => {
    const keys = (query: string) => found(MODELS, query).map((model) => model.key);
    for (const query of ["gpt 5.2", "GPT-5-2", "gpt5.2"]) assert.deepEqual(keys(query), ["3/gpt-5.2"], query);
    assert.deepEqual(keys("opus56"), ["1/opus-5.6", "2/opus-5.6"]);
    assert.deepEqual(keys("anthropic 2 opus"), ["2/opus-5.6"]);
    assert.deepEqual(keys("nothing"), []);
  });

  it("stars and unstars, in the order of starring, and skips models that are gone", () => {
    const both = starred(starred(starred(NONE, "3/gpt-5.2"), "9/gone"), "1/opus-5.6");
    assert.deepEqual(
      favoritesOf(MODELS, both).map((model) => model.key),
      ["3/gpt-5.2", "1/opus-5.6"],
    );
    assert.deepEqual(starred(both, "9/gone").favorites, ["3/gpt-5.2", "1/opus-5.6"]);
    const full = { ...NONE, favorites: Array.from({ length: FAVORITES_MAX }, (_, i) => `x/${i}`) };
    assert.equal(starred(full, "new").favorites.length, FAVORITES_MAX);
  });

  it("starts a model at the level last used with it, else medium, as far as the model has it", () => {
    const [fable] = MODELS;
    assert.ok(fable);
    assert.equal(startLevel(NONE, fable), "medium");
    assert.equal(startLevel(withLevel(NONE, fable.key, "high"), fable), "high");
    assert.equal(startLevel(withLevel(NONE, fable.key, "unheard-of"), fable), "medium");
    assert.equal(runsAt("minimal", ["off", "high"]), "high");
    assert.equal(runsAt("max", ["low", "high"]), "high");
  });

  it("leaves out Claude beside Anthropic's logo only", () => {
    const [model] = MODELS;
    assert.ok(model);
    const named = (maker: string, name: string) => shortName({ ...model, account: { ...model.account, maker }, info: { ...model.info, name } });
    assert.equal(named("Anthropic", "Claude Opus 5.6"), "Opus 5.6");
    assert.equal(named("Anthropic", "Claude"), "Claude");
    assert.equal(named("OpenRouter", "Claude Opus 5.6"), "Claude Opus 5.6");
  });
});
