---
name: code-naming-design
description: Renames variables, parameters, functions, methods, classes and modules so that each name passes the first read. Use when the person asks to rename, or to make the names of some code clear.
---

# Code Naming Design

A name passes the **first read** when a person who has never seen the code reads the name alone and says
correctly what the thing is or does. The person does not open the definition. Each step below serves that test.

## Steps

1. **Set the scope.** Take the files, the package or the names that the person gave. When the person gave none,
   take the files that differ from the default branch.
2. **List each name that the scope defines**: modules, classes, functions, methods, parameters, variables and
   constants. Judge the public names and the parameters first: most readers meet them first. Done when each
   name has a verdict: passes the first read, or fails it.
3. **Choose a new name for each name that fails.** Read the definition and each use of the thing. Write what the
   thing holds or does in one sentence. Then choose the words from that sentence, by the rules below.
4. **Sort each rename by who reads the name**, and act on the sort:

	| Who reads the name | Examples | Act |
	| --- | --- | --- |
	| Only this repository | A local variable, a private function, a module that only its own package imports | Rename it. |
	| Code outside the package | A name in `__all__`, an `export` of a package entry point, a name in the docs of an API | Show the person the old name, the new name and the reason. Rename after the person agrees. |
	| Stored data or another system | A column, a key of a JSON file, an environment variable, a URL, a name from an external standard | Leave it. Report it. |

5. **Rename one name at a time, in each place that holds it**: the definition, the uses, the imports, the tests,
   the docstrings, the comments, the pages of the docs, and each string that holds the name, such as the target
   of a `patch`. Move a module with `git mv`. Done when `git grep -w <old name>` prints only uses of a
   different thing with the same name.
6. **Prove that the code does the same.** Run the tests, the type checks and the linter of the project. When a
   public name changed, regenerate each file that lists it, such as a snapshot or a generated client. Done when
   the checks pass and the diff holds renames only.
7. **Report** one table: old name, new name, the sentence of step 3. Add the names that you left, and why.

## Rules for a name

- **Take the word from the glossary.** The glossary of the project (`GLOSSARY.md`, or a glossary page in its
  docs) gives the word of each concept, and the words to avoid. One concept has one word in all the code:
  `feeder` stays `feeder`, in each module. A concept that the glossary lacks gets its word from the person.
- **Write a name from an external standard as the standard writes it.**
- **Write full words**: `voltage_level`, where `vl` stood. Use an abbreviation that the glossary defines.
- **Name the content, where the type or a filler word stood**: `feeders` for `data`, `open_switches` for
  `result`, `hours_by_day` for `mapping`.
- **Give a number its unit**: `timeout_seconds`, `voltage_kv`.
- **Let the form show the kind:**

	| Kind | Form | Example |
	| --- | --- | --- |
	| Function, method | A verb and what it gives or changes | `read_feeders`, `recalculate_hours` |
	| Class | A noun | `GridSegment` |
	| True or false | A statement that reads as true or false | `is_open`, `has_twin` |
	| Collection | A plural | `stations` |
	| Lookup | Value, `_by_`, key | `feeder_by_mrid` |
	| Module | The one thing that it holds | `topology.py` |

- **Name all that a function does.** A function that reads and also writes says both, or becomes two functions
  when the person agrees.
- **Match the length to the reach.** A name that lives for three lines can be one word. A name that other
  modules import carries each word that tells it from its neighbours.
- **Give opposites matching words**: `open` and `close`, `first` and `last`, `source` and `target`.
- **Give the new name the full place.** The old name leaves the code, the comments and the docs.
