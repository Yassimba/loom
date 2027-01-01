import assert from "node:assert/strict";
import { it } from "node:test";
import { afterAts, finishedName, namedBy } from "../typed.ts";

const people = ["Yassin", "Bjorn B", "Anna Smith", "Anna", "Jan Bos", "Jan Vos", "Zoë"].map((name) => ({ name }));
const named = (text: string) => afterAts(text).map(({ typed }) => namedBy(typed, people)?.name);

it("finds the people whose name was typed, in any case", () => {
  assert.deepEqual(named("@yassin ziet er goed uit"), ["Yassin"]);
  assert.deepEqual(named("Kijk @bjorn, en (@zoe)."), ["Bjorn B", "Zoë"]);
  assert.deepEqual(named("@anna smith @anna hi"), ["Anna Smith", "Anna"]);
});

it("does not guess", () => {
  assert.deepEqual(named("@jan @yas @yassimba/loom @yassin/loom @yassin.dev"), [undefined, undefined, undefined, undefined, undefined]);
  assert.deepEqual(named("mail me@yassin.nl"), []);
  assert.deepEqual(named("> Bjorn: @yassin look\n\nokay"), []);
});

it("waits until a name can't be a longer one", () => {
  const finished = (text: string) => {
    const found = finishedName(text, people);
    return found && `${found.who.name}: ${text.slice(found.start, found.nameEnd)}|${text.slice(found.nameEnd, found.typedEnd)}`;
  };
  assert.equal(finished("@yassin"), undefined);
  assert.equal(finished("hoi @YASSIN kijk"), "Yassin: @YASSIN| ");
  assert.equal(finished("@bjorn "), undefined);
  assert.equal(finished("@bjorn b"), undefined);
  assert.equal(finished("@bjorn b "), "Bjorn B: @bjorn b| ");
  assert.equal(finished("@bjorn kijk"), "Bjorn B: @bjorn| k");
  assert.equal(finished("@anna s"), undefined);
  assert.equal(finished("@anna, kijk"), "Anna: @anna|,");
});
