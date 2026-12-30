---
name: bdd
description: Grill the user for the behaviour of a feature, one concrete example at a time, and write their answers as Gherkin. Use when defining behaviour or acceptance criteria, writing or reviewing .feature files, or wiring pytest-bdd or behave.
---

# BDD

Grill the user until you share one understanding of the behaviour. Then write that understanding as Gherkin.

**You bring the situations. The user decides every outcome.** A `Then` the user did not choose is a guess: ask.

Word every situation, option and scenario with /technical-writing, so the user pictures each one on the first read. Ask one question at a time, as /grilling does.

## Steps

1. **Check that it deserves Gherkin.** The behaviour is stable, and a sentence about it helps someone picture a real use of the product. For scaffolding, framework glue, or code still finding its shape, say so and propose a plain test. Done when you have told the user which it is, and they have agreed to go on.
2. **Name the story.** One small story: who, what they can do, why it matters. Read the code and the ticket for it, and ask the user what you can't find. Done when the user has confirmed the story in one sentence.
3. **Grill the example map.** Call /grilling and follow it as written: one question, its recommended answer, then wait. **The example map** below only says what the tree holds. Done when:
   - every rule has an example it allows and an example it refuses;
   - every example has an outcome the user chose;
   - every unknown is a recorded question.
4. **Read it back as Gherkin.** Write it by **The feature file**: each `Then` in the user's own words. Pass every scenario through the **Quality gate**. Show the scenarios, the open questions and the parked stories. Done when the user has confirmed every scenario. A correction sends that example back to step 3.
5. **Write the `.feature` file** where the project keeps them. List the open questions and the parked stories in the `Feature` description, under those two names. Stop here.

**To implement the scenarios**, when the user asks for it, read [references/automate.md](references/automate.md).

**To review existing Gherkin**, apply **The feature file** and the **Quality gate**, and **Glue** in [references/automate.md](references/automate.md) to step definitions. Report each finding with its smallest correction. Change no files.

## The example map

The design tree you grill is an **example map**: the story, its rules, the examples of each rule, and the outcome of each example.

- **Rules first.** Bring the rules you found in the code and the ticket as candidates. The user says which hold, and adds their own.
- **Then the examples of each rule.** Bring the situations the user has not thought of: the plain case, each boundary (just inside, exactly on, just outside), the empty case, the same action twice, and each way it fails.
- **Show the map when you start a rule.** Draw the story, its rules and their examples as one diagram. Mark each example settled, open or parked, so the user sees where the question sits.
- **Ask for the outcome.** State the situation with real names, amounts and dates. Draw it when it has a shape, by the **Draw first** rule of technical-writing: a timeline, a sequence between parties, a before and after. Ask what happens. Give the outcomes you can see as options, and always "something else":

  ```
  ❓ **An expired card at checkout**: Priya has a basket of £12 and a
  card that expired last month. She pays. What happens?

  card expires ──── 30 days ──── Priya pays £12

  A. The payment is refused and the basket is kept.
  B. The payment is refused and the basket is emptied.
  C. Something else.

  ➡️ A: the code keeps the basket today (`checkout.ts:88`).
  ```

- **Say what each option changes for the person in the story**, in one line, when the option alone leaves it open.
- **Ground the recommended answer.** Cite the line when the code or a document decides it. Say that it is your guess when nothing does.
- **"I don't know" is an answer.** Record it as an open question, with who can answer it. Keep it out of the scenarios.
- **Out of scope is an answer.** Park the situation as a new story.
- **A story that keeps growing is too large.** Past five rules, propose a split, and park the rest.

## The feature file

- Title the `Feature` in business terms, never by a module or an endpoint.
- Write one `Rule` per rule of the map, and one `Scenario` per example.
- Write in the language the domain experts speak. A first line `# language: nl` switches the keywords.
- Put one thing in each step. Use one phrasing per state, and reuse it.
- Fold scenarios that differ only in values into a `Scenario Outline`. Its table holds the key examples, never a test matrix.
- Put in `Background` only the context a reader needs, in at most four lines. Technical setup belongs in hooks.

## Quality gate

Every scenario passes all six:

1. **One observable behaviour.** The scenario explains one rule, boundary or outcome.
2. **Domain language.** It reads with business words alone, as if it were 1922 and there were no computers. It names the business action, with no clicks, fields, URLs, selectors, table columns, class names or HTTP details.
3. **Concrete.** Vivid names, real amounts, dates and states: "a global administrator named Greg". Never `user1`, `foo` or "the result is correct".
4. **Clean semantics.** `Given` is context, `When` is one event, `Then` is a result someone outside the system can see.
5. **Short and independent.** Three to five steps, runnable in any order.
6. **Unclear wording goes back to the user.** A scenario that needs explaining, or that only implementation detail can express, returns to step 3.
