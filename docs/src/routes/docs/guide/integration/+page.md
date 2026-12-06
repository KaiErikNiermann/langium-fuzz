# Integrating into a project

The [quickstart](/docs/quickstart) shows the test file. This page covers the rest of adding langium-fuzz to a language that already exists: deciding whether it is worth it, fitting it into the project's build, lint and CI, replacing a fuzzer the project already has, and working through the first failures. The advice comes from adding it to the language servers of two existing languages, one of which already had a hand-written fast-check suite.

## When it is worth it, and when it is not

langium-fuzz pays off when the grammar is not the whole story: a custom `TokenBuilder`, a formatter, validators and scope providers, or a grammar that is still changing. It checks that these never crash on any input and that the grammar does not accept documents its own parser cannot follow. On both languages its first runs found bugs that their unit tests had not, and in one case an existing fuzzer passed at its default settings: a grammar that accepted forms the language's reference implementation rejects, validators that crashed on half-parsed declarations, and a formatter that indented a comment differently on each run.

It is not necessary, or not enough, in these cases:

- *The bugs you care about are semantic.* The standard properties check that nothing throws, that generated documents parse and that the formatter is stable. They do not check that a diagnostic is right, that a reference resolves to the right declaration, or that a type checker accepts what it should. Those need properties of your own, over `grammarArbitrary` or over hand-written generators of well-typed programs.
- *The lexer is mostly not in the grammar.* With indentation-aware lexing, lexer modes or tokens added in code, the generator writes text the real lexer reads differently, and the lexer check drops it. Run `inspectGrammarArbitrary` first: if it drops most documents, the generated-document properties test little, though the parse-totality properties on arbitrary text and mutated files still work.
- *The grammar is small and stable and has nothing custom around it.* A handful of rules with Langium's default lexer, no formatter and no validators gives the properties little to find beyond what a few unit tests cover. It costs a few seconds per test run, so adding it anyway is cheap, but do not expect findings.
- *Another implementation already checks the same inputs.* A differential test against the language's reference compiler or interpreter on generated input is a stronger oracle than "parses without errors". langium-fuzz can supply that input (see below), but it does not replace the comparison.

## Fitting it into the project

1. *Vendor and depend on it* as in [installation](/docs/installation), and commit the tarball. The lockfile changes with it; if the default branch moved on in the meantime (dependency bumps are the usual case), regenerate the lockfile with the package manager after rebasing rather than merging it by hand.
2. *Use the services the language really runs with*: the generated module and the project's own module, so its `TokenBuilder`, validators, scope providers and formatter are what gets tested. If the tests import the language through its package name and that resolves to compiled output, build before running the suite, or the suite tests the previous build. A test that fails only on a fresh checkout is usually this.
3. *Choose the corpus with care.* Real documents of the language are the best seed for mutation, but leave out files the language's reference implementation itself rejects: "corpus documents parse without errors" fails on them for a reason that is not yours.
4. *Lint.* `fuzzSuite` registers the tests itself, so `sonarjs/no-empty-test-file` reports the file. It reports before line 1, where no inline comment reaches, so turn it off for that one file in the ESLint config:

   ```js notwoslash
   {
     files: ['test/fuzz.test.ts'],
     rules: {'sonarjs/no-empty-test-file': 'off'},
   },
   ```

5. *Keep the default run in the normal test command and CI.* At 1500 to 2000 runs per property the whole suite took 5 to 13 seconds on the two grammars (December 2026, on a loaded machine), so the default 200 runs adds little to a test run. The seed is fixed, so CI is reproducible.
6. *Add a recipe for long runs* that passes the run count and seed through, so "run it harder" is one command:

   ```text
   fuzz runs="2000" seed="random":
       LANGIUM_FUZZ_RUNS="{{ runs }}" LANGIUM_FUZZ_SEED="{{ seed }}" pnpm exec vitest run test/fuzz.test.ts
   ```

## Replacing a fuzzer the project already has

A hand-written fast-check suite for a Langium language usually re-encodes the grammar as `fc.letrec` generators for its rules. That copy drifts from the grammar on every change, and its properties are mostly the standard ones under other names. Before deleting it:

- *Map each old property to a standard one.* Parse totality on arbitrary text, on token soup and on mutated real files; generated documents parse; formatter idempotence, "changes only layout" and totality all have direct counterparts. Some old properties are implied by others: "formatted output still parses" follows from "format changes layout only", since the parser only sees the token sequence that property keeps the same.
- *Keep what is not grammar-derived.* Properties about meaning (algebraic laws of an expression language, a model the output is compared with, a differential test against another implementation) stay. Point their generators at `grammarArbitrary(...).document` where the input only needs to be syntactically valid, and keep hand-written generators only for the semantic layer the grammar cannot express.
- *Run both side by side once,* with the same run count on several seeds, and compare what each finds. In the replacement described here, the grammar-derived suite found three bugs on its first runs, while the hand-written suite passed at its default settings (it was not run on other seeds).
- *Move the knobs.* If the old suite read its own environment variables for runs and seed, update the recipes and docs to `LANGIUM_FUZZ_RUNS` and `LANGIUM_FUZZ_SEED` in the same change, and drop the direct fast-check dependency if nothing else uses it.

## Working through the first failures

Expect the first runs to fail; that is the point. A failure prints the shrunk counterexample, and the error behind it follows under "Caused by" in vitest's failure summary on stderr. When a validator crashes, Langium also logs each caught exception, many times over while fast-check shrinks, so look for the summary at the end of the output.

For each failure, decide whose bug it is before fixing anything:

- *"Generated documents parse without errors" fails.* The grammar accepts a token sequence its parser cannot follow, usually an optional element that can also start what comes after it. Check the language's reference implementation (its compiler, or the parser of the tool that reads these files) on the counterexample and on a few variations:
  - If the reference rejects the form, the grammar is more permissive than the language. Tighten the grammar to what the reference accepts, and look for neighbouring forms it also accepted wrongly; one such failure led to two invented keywords and a missing one in the same rule.
  - If tightening the grammar would make error recovery worse, keep the grammar permissive and report the form from a validation check instead. Measure before deciding: count the parse errors on a deliberately broken file before and after the grammar change. In one case requiring a terminating semicolon in the grammar took a sample file from 5 parse errors to 105, because one bad value then ended the whole block; a validation check gave the same diagnostic with none of that.
  - When the grammar stays ambiguous on purpose, say so next to the fuzz suite, with the seed and run count that reach it, so a long run that finds it again is recognised.
- *The language server property fails with "An error occurred".* A validation check or scope provider threw. The usual cause is a property the generated AST types declare as required that is `undefined` after error recovery: a declaration whose name the parser never reached. Guard the check, and let the parse error speak for the broken input.
- *"Format is idempotent" fails.* Compare the formatter's text edits for the counterexample, not only its output. Two identical edits at one position point at the formatting framework rather than your rules; reduce it to a minimal grammar and formatter to confirm, record it as an upstream issue, and work around it locally until a release fixes it.

Then, for each fix:

1. turn the shrunk counterexample into a unit test, and check that it fails without the fix;
2. rerun the fuzz suite, since a fix can bring its own bug: a rewritten validation check that crashed on an incomplete directive was caught this way before it was committed;
3. run the long recipe on several seeds (for example 1500 to 2000 runs on three seeds) before calling the suite clean. A rare ambiguity may still need tens of thousands of runs to show.

## What stays your job

langium-fuzz generates syntactically valid documents and checks that the toolchain survives them. The strongest next step is usually a differential property: feed `grammarArbitrary(...).text` to the language's reference implementation as well, and fail when it rejects a document the Langium parser accepts. That finds the places where the grammar is more permissive than the language, before a user does.
