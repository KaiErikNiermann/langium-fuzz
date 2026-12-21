<script lang="ts">
  import ExampleSource from '#lib/components/ExampleSource.svelte';
  import grammar from '../../../../../examples/finding-grammar-bugs/tasks.langium?highlight';
  import language from '../../../../../examples/finding-grammar-bugs/language.ts?highlight';
  import variants from '../../../../../examples/finding-grammar-bugs/variants.ts?highlight';
  import suite from '../../../../../examples/finding-grammar-bugs/tasks.test.ts?highlight';
</script>

# Finding grammar bugs

A toy Langium language with three planted bugs, one for each kind of check langium-fuzz runs: a grammar the parser cannot follow, a validator that crashes on an unresolved reference, and a formatter that breaks comments. The standard properties find all three, and fast-check shrinks each to a document of a few tokens. The files are in `examples/finding-grammar-bugs/` in the repository, and run as part of its test suite.

## The toy grammar

A task runner: tasks that need other tasks, and steps that run a command with arguments or set a variable.

```text
task build needs fetch {
  mode = "release"
  run "cargo" build release
}
```

<ExampleSource html={grammar} file="examples/finding-grammar-bugs/tasks.langium" />

The grammar looks fine, and every document anyone wrote by hand while designing it parses. The bug is in `Run`: its arguments are a list of `ID`s with nothing after them, and the next step, a `Set`, also starts with an `ID`.

## The language

The validator warns about a task that needs itself, and the formatter puts the document on one line. Both have a bug next to their fixed version:

<ExampleSource html={language} file="examples/finding-grammar-bugs/language.ts" />

A real project would get its services from the module `langium generate` writes; here they come from the grammar file through `createServicesForGrammar`, so the example needs no generated code.

## The fuzz suite

Each variant has one bug; `fixedTarget` has none. The test runs the standard suite on the fixed language and checks that the properties find each planted bug:

<ExampleSource html={variants} file="examples/finding-grammar-bugs/variants.ts" />

<ExampleSource html={suite} file="examples/finding-grammar-bugs/tasks.test.ts" />

`check.ts` returns what a run did instead of throwing. `report.ts` uses it to print each failure with its counterexample. These are its results at the default seed, 200 runs per property.

## What it finds

### The grammar: an argument read as the next step

```text
fails: generated documents parse without errors
  counterexample: [" task a { run \"\" A = \"\" } "]
  Expecting token of type '}' but found `=`.
```

The generator built a task with two steps, `run ""` and `A = ""`. Printed one after the other they are `run "" A = ""`, and the parser takes `A` as an argument of `run`, then finds `=` where it expected another argument or the end of the task. No hand-written test had a `run` step followed by an assignment.

The fix is in the grammar: end both kinds of step with a semicolon, so an argument list has a visible end.

```text
Run: 'run' command=STRING (args+=ID)* ';';
Set: variable=ID '=' value=Value ';';
```

### The validator: an unresolved reference

```text
fails: build, validation and completion never throw
  counterexample: ["  task a#\nneeds a#\n, _ { } ",0]
  Langium logged an error (and 1 more): An error occurred during validation:
    TypeError: Cannot read properties of undefined (reading 'name')
```

The task `a` needs itself and `_`. The first need resolves (the validator warns about it, as it should), but no task is called `_`, so the second reference has no target, and `need.ref!.name` reads a property of `undefined`. The comments play no part, and the `0` is the second input of the property, the offset it asks for completion at. Langium catches the exception, logs it and reports it as an error diagnostic on the task, so the editor shows a confusing error instead of crashing; the property fails on it and shows the logged exception with its stack. Comparing `need.ref === node` fixes it: an unresolved reference is simply not the task itself.

### The formatter: a comment swallows the rest

```text
fails: format changes layout only
  counterexample: [" task _ {#\n} "]
  formatted: "task _ {# }"
```

The document has a `#` comment inside an empty task, just before the closing brace. Collapsing every whitespace run to a space puts `}` inside the comment, which runs to the end of the line, so the formatted document is missing the brace. The input came from the noisy layout, which puts comments and odd whitespace between tokens; without it a formatter is never shown a comment unless the corpus has one. `formatTasks` collapses whitespace outside strings and ends every comment with a line break.

## Run it

From a checkout of langium-fuzz:

```sh
pnpm exec vitest run examples
just build && node examples/finding-grammar-bugs/report.ts
```
