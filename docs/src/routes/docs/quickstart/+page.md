# Quickstart

A fuzz suite for a Langium language is one test file. It derives a generator from the language's grammar and registers the standard properties as vitest tests.

## Write a fuzz suite

Create `test/fuzz.test.ts` in the language's package. `fuzzSuite` takes a name and the target, or a function returning it, so the services are created when vitest collects the file:

```ts
/// <reference types="node" />
import type {DefaultSharedModuleContext, LangiumServices} from 'langium/lsp';
declare function createMyLanguageServices(context: DefaultSharedModuleContext): {MyLanguage: LangiumServices};
// ---cut---
import {readFileSync, readdirSync} from 'node:fs';
import {EmptyFileSystem} from 'langium';
import {langiumFormatter} from 'langium-fuzz';
import {fuzzSuite} from 'langium-fuzz/vitest';
// import {createMyLanguageServices} from '../src/language/my-language-module.js';

// Real documents: they are parsed, mutated and formatted too.
const corpus = readdirSync('test/corpus').map((file) =>
  readFileSync(`test/corpus/${file}`, 'utf8')
);

fuzzSuite('my-language', () => {
  const services = createMyLanguageServices(EmptyFileSystem).MyLanguage;
  return {services, format: langiumFormatter(services), lsp: true, corpus};
});
```

Each field after `services` turns on more properties:

- `corpus` adds a property that every corpus document parses, and makes the corpus a seed for mutation;
- `format` adds the formatter properties; `langiumFormatter` runs the language's `Formatter` service, and any `(text) => string` function works too;
- `lsp: true` builds every document through the workspace (linking, scoping, validation) and asks for completion, which needs the full `LangiumServices`.

The [properties guide](/docs/guide/properties) lists what each property checks. For adding a suite to an existing project, including one that already has a fuzzer, and for when langium-fuzz is not worth it, see [integrating into a project](/docs/guide/integration).

## Run it

```sh
pnpm exec vitest run test/fuzz.test.ts
```

Every property is one test with 200 runs. When one fails, fast-check shrinks the input and reports the smallest document it found, with the seed and the path to replay it:

```text
Property failed after 3 tests
{ seed: 20261204, path: "2:2:1:1:1:1:1:3:2:2:2:2:2:3:2:2:2:2:2:2:2:2:2:2:2:2:2:2:2:2:2:2:2:2:2:2:2:2:2:2:2:2", endOnFailure: true }
Counterexample: [" task _ { run \"\" a = \"\" } task _ { } "]
Shrunk 41 time(s)
```

The test's error says what went wrong with that document; here, the parser expected `}` and found `=`. This failure is the first one in the [worked example](/examples/finding-grammar-bugs).

## Fix the seed

The seed is fixed by default, so the suite tests the same inputs on every run and a failure in CI reproduces locally. Two environment variables change that without editing the test:

| Variable | Default | Meaning |
| --- | --- | --- |
| `LANGIUM_FUZZ_RUNS` | `200` | runs per property |
| `LANGIUM_FUZZ_SEED` | `20261204` | the seed; `random` picks a new one on every run |

A longer search, for a nightly job or before a release:

```sh
LANGIUM_FUZZ_RUNS=20000 LANGIUM_FUZZ_SEED=random pnpm exec vitest run test/fuzz.test.ts
```

When a random run fails, fast-check prints the seed it used: set `LANGIUM_FUZZ_SEED` to it to rerun the same inputs. Once the bug is fixed, keep the counterexample as a regression test, for example as a file in the corpus when it is a valid document, rather than only as a seed in a log.
