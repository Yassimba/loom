---
name: code-interface-design
description: Cognitive load of a public interface, kept low for the people and agents who call it. Use when the user designs, consolidates or reviews an SDK or library, an HTTP API or a CLI, or asks for good DX or AX.
---

# Code Interface Design

Design the interface from the **call site**: the code or the request that a caller writes. The one measure is **cognitive load**: what a caller, human or agent, must hold in mind to write a correct call. Working memory holds about four things, so a caller has a small **concept budget**. Spend it on few nouns, one verb per action, and one rule for cost. The aim is a **pit of success**: the shortest call is the correct call.

For an HTTP API, read [`REST.md`](REST.md) too: it gives each rule in terms of resources, methods and responses.

For where a seam goes and how deep a module is, invoke `codebase-design`. This skill covers what the caller sees.

## Steps

1. **Take stock.** For an interface that exists: list each public name, and find its callers. For a new one: list the people and programs that will call it. Done when each public name is on the list with its number of callers, or each kind of caller is named.
2. **List the tasks.** Write each thing a caller does with the interface as one line of intent, ranked by how often it happens. Done when each caller of step 1 has its tasks on the list, and the top three are marked.
3. **Write the call sites first.** For each top task, write the call that a caller wants to write, before any signature exists. Done when each top task is at most five lines, and each argument tells its role by its name alone.
4. **Name the concepts.** List each noun that the call sites use. Merge two nouns that a caller cannot tell apart at the call site: where a value comes from is implementation. Done when each noun has a one-sentence definition and the list has at most five.
5. **Group the verbs.** Put each public call in one group by what it gives back. Done when each call is in exactly one group, at most five groups exist, and each action has one call.
6. **Layer the levels.** Sort the groups into three levels of **progressive disclosure**: the common read, the less common change, the rare extension. Done when the code of level 1 names only concepts of level 1.
7. **State the cost rule.** Say in one sentence which calls are free, which one does the expensive work, and which are lazy. Done when the name of each call tells if it reaches a network, a disk or a large computation.
8. **Write the errors.** For each way a call of level 1 fails, write the error by the rule under "Errors". Done when each such failure has one.
9. **Test against each rule.** Go through each rule under "Rules", and each rule of `REST.md` for an HTTP API. Done when each rule holds, or the report names the rule that fails and the reason.
10. **Test the first read.** Give the call sites of step 3, and nothing else, to a sub-agent with a fresh context, and ask what each one does and what it costs. Done when its answer agrees with the intent of each task and with the cost rule; else the name is wrong, never the reader: correct the names and run it again with a new sub-agent.

Report the result as: the concepts with definitions, the groups as one table, the three levels as call-site code, the cost rule, and, for an interface that exists, each name that goes away with the call that replaces it.

## Rules

### The three loads

Sort each thing a caller must know into one load, then act on it:

| Load | What it is | Do |
| --- | --- | --- |
| **Intrinsic** | The difficulty of the domain itself | Leave it, and use the caller's own words for it |
| **Extraneous** | What the interface adds: a second word for one thing, an order of calls to remember, an option with no default, a platform term | Remove it. Each rule below removes one kind |
| **Germane** | The effort to build one mental model of the interface | Support it: one page, one pattern that each part repeats |

Measure a design by what a caller holds in mind at one call site.

### Concepts

- **One word, one meaning.** The same word means the same thing in each call, doc and error.
- **Use the caller's words.** Take nouns from the domain glossary of the project; a platform term stays inside.
- **One concept per kind of thing the caller handles.** A stored value, a derived value and a fetched value that are read in the same way are one concept.
- **Deleting beats adding.** A consolidation names each concept and call that goes away, and the call that replaces it.

### Verbs

- **One verb per action.** One call takes one item or many; a second verb for the plural is a second thing to learn.
- **The same shape in, the same shape out.** Each call of a group gives the same type, so calls compose.
- **Building blocks.** Give small calls that compose in any order. A caller, and above all an agent, assembles the workflow at run time; a call that bundles a workflow blocks each partial flow.
- **Chain to build, call once to act.** A chain selects, plans and configures on values that do not change. One named call at the end does the effect.

### What the caller must hold in mind

- **At most four things at one call site.** Count the nouns, the options and the facts from earlier calls that a caller needs to write one call. More than four: split the call or give defaults.
- **The inputs show the order.** A call needs only what its arguments name. When an order is real, the second call takes what the first gives.
- **Decide late.** A caller starts with no choice of mode, format or strategy; a choice comes only when the task needs it.
- **One pattern, repeated.** Each part of the interface has the same form, so what a caller learns in one place holds in each other place.
- **Each name tells its role.** A reader of a call site tells what each argument does with no doc open.

### Defaults and cost

- **The default is the safe choice.** A call with no options reads little, changes nothing and gives a correct answer: the shortest call for each top task is correct and cheap.
- **Options come after.** The common case takes the fewest arguments; each option has a default.
- **The interface owns its resources.** It opens and closes its connections, files and caches itself; the caller holds one object.
- **A whole answer or an error.** A call gives each asked item, with an explicit empty value where none exists, or it fails.

### Errors

An error is part of the interface. Each one carries:

1. a **stable code** that code and agents branch on;
2. the cause, with the name of the item that failed;
3. the **next call or action** that corrects it.

The prose can change between versions; the code stays.

### For agents

An agent reads names, types and docstrings, and tries things. Design for that:

- **Typed names over text.** A name the agent can complete or import replaces a string it has to guess.
- **One way to do each task.** Two ways double what the agent can get wrong.
- **One page.** The top docstring or the top page of the description holds the concepts, the groups and the cost rule, so one read is enough to start.
- **The same result each time.** The same call on the same input gives the same answer.

## Example of the shape

A made-up SDK for orders, to show the form of a result:

```python
shop = Shop.connect()                               # make
late = shop.filter(Order.due < today)               # select: free
rows = late.table(Order.id, Order.total, Customer.name)   # read: the one call that fetches
paid = late.set(status="paid")                      # change: one item or many, gives a new value
```

Concepts: Shop, Table, Column. Cost rule: selecting is free, `table` fetches. `Customer.name` comes from another system, and the caller does not see that.
