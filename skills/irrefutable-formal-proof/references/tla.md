# TLA+ models

The chart command checks the spec with `everystate`, which the first run fetches with `npx` and which needs the network once. It needs no Java. To check with TLC in its place, set `TLA2TOOLS` to the path of `tla2tools.jar`, and `JAVA` to a Java binary. The reports say "TLC" for either checker, because `everystate` prints TLC's output.

To run a check outside the chart command, or to check a recorded run of the code against the spec, read [`everystate.md`](everystate.md).

## Model the code

- Model the steps, not the code: one variable for each piece of state the promise depends on, and one action for each step that can interleave with another. A read followed by a write is two actions, unless a lock or a transaction makes it one.
- Model the failures as actions: a lost message, a timeout, a crash, a retry. Most ordering bugs need one of them.
- Use the code's names, and put a comment on each action that names the function it stands for.
- Bound the model with constants in the `.cfg`, such as 2 or 3 workers and 3 retries. Most design bugs show at these sizes.
- Write a type invariant first, such as `TypeOK`. It catches mistakes in the model before they pass as findings.
- Write "never bad" as an INVARIANT. Write "eventually good" as a PROPERTY, and give `Spec` fairness on the actions that must keep happening, or the property fails on a behaviour that just stops.

## Model a data shape

Some promises are about how records relate, not about order: each account has one owner, no folder contains itself. Model the records and check the rule as an INVARIANT.

- Give each kind of record a small constant set, such as 2 accounts and 3 users, and each relation one variable, such as `owner \in [Accounts -> SUBSET Users]`.
- **Model the writes.** Start from the empty store, and make each function that writes the relation one action. The check then gives the shortest run of writes that stores the bad shape, the chart draws it, and trace conformance applies.
- **Model the store alone** when writers outside the code reach it, such as an import, a migration, or a second service. Let `Init` allow every arrangement that the store's own constraints admit, and let `Next` leave the variables unchanged. A bug is then a start state with no path, so retell it as the records it holds.
- The arrangements multiply with every record you add. Keep the sets at the smallest size that can show the bug.

When the smallest useful sizes are too many to enumerate, use Alloy, which hands the same question to a solver. It costs what `everystate` saved: Alloy needs Java, it has no chart, and it has no trace conformance, so the match between model and code rests on review. Say so in the report, and pin the Alloy version in the verify skill.

## Write the spec

- Write each rule that the operator agrees to as an INVARIANT. A rule can be about a screen, a result, a stored value, or a message. If the model has no variable for a rule, add the variable. Never weaken a rule to make it hold.
- Write `Next` as a disjunction of the actions, such as `YouPressPlay \/ YouPressStop`. If you do not, TLC names every step `Next`.
- A state with no step out breaks `NoDeadlock`, also when it is a correct end state. When an INVARIANT or a PROPERTY already has that name, the rule is `CHECK_DEADLOCK`. Add to `Next` an action that is true only in the end states and changes nothing, such as `Done == phase \in {"paid", "failed"} /\ UNCHANGED vars`, and give it a label in `step()`.
- TLC goes past a state that breaks a rule, so a model with no limit on its states can run without end. Keep the constants small, or add a CONSTRAINT.

## Write the view

To show the operator's words, the view exports `state(vars)`. The value that `state()` returns picks the form:

- A string gives a flat chart: `export const state = (v) => (v.paid ? "Paid" : "Paying");`
- An array gives parent states: `export const state = (v) => v.main.split(".");`
- An object gives one parallel region for each key: `export const state = (v) => ({ Playback: v.playback, Volume: v.volume });`

Label each state with what the operator can see or cares about, such as "Paying" or "Lease held, write pending". Keep variable names out of labels. In `vars`, a TLA+ sequence is an object with keys from 1, so `v.pc[1]` is `pc[1]`. A set is an array.

The view can also export `step(action, from, to)`. It gets the TLC action name and the values before and after the step, and it returns the label of the arrow. Write each step label as the operator sees it happen, such as "you press play" or "the connect fails". Do not name the code or the TLA+ action. Two actions that end the same in the chart get the same label, so that they share one arrow.

When a step can occur only in some conditions, end its label with the condition in brackets, in the operator's words, such as `you press play [while the file loads]`. In a regions chart, the command writes the condition on the other regions on the arrow, in the words of their labels, such as `[when Offline]`. Your brackets replace it, and two arrows from one state can then look the same. So in a regions chart, do not write brackets for a condition on another region. When a value that no label shows decides where a step goes, name the result in the label, such as "the roster read fails".

The view can also export these:

- `group(vars)` returns the name of a phase. Each chart state gets the color of its group. When the model states behind one chart state are in different groups, that state gets no color.
- `colors` gives each group name a color class.
- `title` is a string that the chart shows at the top.

The command calls `state()` and `group()` at most once for each model state, and `step()` at most once for each step. The chart and the report both use those answers. Make each function depend only on its arguments.

## Keep the chart readable

The chart does not draw a step that stays in one label. Split a label when the operator must see such a step.

Aim for about 20 arrows or fewer. First return coarser labels from `state()`. Give one label to values that act the same, and leave out a detail that the operator does not need, such as a call in flight whose return changes nothing. Keep each state of a bug path, and keep each mark. When a merge changes a `breaks` state to `mayBreak`, it hides where a rule breaks. Do not merge two states that break different rules, because the operator then cannot see which rule breaks where.

If the chart is still too busy, return `null` from `step()` for the steps that the operator does not need, such as a reset that every state has, or a step whose arrow repeats what other arrows show. Obey these rules when you hide steps:

- Keep each chart state reachable by arrows from a start state.
- Keep at least one arrow out of each chart state that has a step out in the model.
- Hide all the steps of an arrow, or none of them. When you hide only some, its condition gets narrower.
- In the hand-off, say which steps the chart hides.

The chart has a budget of 500 states, counted by TLC on the config as written. Above that, the chart draws only the paths to the rules that break, and when no rule breaks, the command writes no `chart.mmd`. It still checks each rule, and the report gives the state count and each bug path. To see the whole graph, make the model smaller.

## Read the report

- **Marks.** In the chart, a state that breaks a rule has the class `breaks`. When only some model states behind it break the rule, it has the class `mayBreak`. The Legend names the rules of each mark. When two rules break, it names both on one mark, so say in the hand-off which state breaks which rule. In a regions chart, a state gets a mark when each combination of region states that includes it can break a rule. When a combination can break a rule and none of its states has a mark, each state in that combination gets a mark.
- **States after a bug.** TLC goes past a state that breaks a rule, so the chart shows the states after a bug.
- **VIEW and SYMMETRY.** TLC counts states that it treats as the same as one state, and the chart draws that one state. An arrow can lead to it rather than to the state that the step reaches, and the report says so.
- **CONSTRAINT and ACTION_CONSTRAINT.** TLC checks the rules in each state past the bound, but it does not explore that state or check it for deadlock. When TLC's shortest path for a rule ends in such a state, the chart draws that state, and the report gives that path. The chart does not draw the other states past the bound. A deadlock in such a state does not show. TLC also checks the rules after each step that an ACTION_CONSTRAINT excludes, also when it reaches the next state another way. When TLC's shortest path for a rule ends with such a step, the chart draws that step.
- **Rules not checked.** The command checks the rules with TLC on the config as written, with one worker. When a rule breaks, the command removes that rule and runs TLC again, until no rule breaks. After the first break, each run stops at 100,000 distinct states. When a run reaches that bound or stops on an error, the report lists the rules that it did not check under "Rules not checked", and the chart does not mark them. A rule that is not checked can hold or break. To check it, remove the rules that break from the config, or make the model smaller. The bound adds a module that changes TLC's order of the variables, so for a property TLC can find a different counterexample than a run without the bound.
- **TLC output.** `tlc.out` is what TLC printed on the config as written. When the chart does not show the bug path of a rule that breaks, `tlc-RULE.out` is what TLC printed for the run that found it. Under TLC on Java, when TLC repeats its first warning, plain TLC prints it twice, but `tlc.out` shows it once, because TLC leaves the second copy out of the output that this command reads. That happens only when Java runs with `-XX:+UseParallelGC`, since otherwise TLC's first warning is its advice to pass that flag, which it prints once.

## Replay each bug

When the model describes code, replay each bug path against the real code, as a test or a live repro, one step for each action. If a bug does not occur, treat the model as wrong until you show that it is not.
