# Properties

`fuzzProperties(target)` returns the standard properties for a language as named fast-check properties; `fuzzSuite` from `langium-fuzz/vitest` registers each as a vitest test. This page lists what each one checks and what it needs.

## The fuzz target

| Field       | Turns on                                                           |
| ----------- | ------------------------------------------------------------------ |
| `services`  | the parser properties; required                                    |
| `generator` | options for the generated documents, see [the generator](/docs/guide/generator) |
| `corpus`    | the corpus property, and the corpus as a seed for mutation         |
| `format`    | the formatter properties                                           |
| `lsp`       | the language server property; needs full `LangiumServices`         |

Pass the language's own services, from its generated module, so that a custom `TokenBuilder`, scope provider or validator is what gets tested. `createServicesForGrammar` from `langium/grammar` also works, for a grammar with no generated code yet.

Unless `generator.layout` is set, half the generated documents use the noisy layout, so the formatter and the language server properties also see comments, tabs and line breaks between tokens.

Without vitest, run them with fast-check directly:

```ts
import type {LangiumServices} from 'langium/lsp';
declare const services: LangiumServices;
// ---cut---
import fc from 'fast-check';
import {fuzzProperties} from 'langium-fuzz';

for (const {name, property} of fuzzProperties({services})) {
  await fc.assert(property, {numRuns: 500});
}
```

## Parser properties

| Property                                 | Input                                                                                    | Fails when                  |
| ---------------------------------------- | ---------------------------------------------------------------------------------------- | --------------------------- |
| parse never throws on arbitrary text     | any string up to 400 characters, lone surrogates included                                 | the parser throws           |
| parse never throws on token soup         | keywords, terminal values and separators in random order                                  | the parser throws           |
| parse never throws on mutated documents  | generated and corpus documents with one to four edits                                     | the parser throws           |
| generated documents parse without errors | grammar-derived documents                                                                 | any lexer or parser error   |
| corpus documents parse without errors    | every `corpus` document                                                                   | any lexer or parser error   |

A parse that reports errors is fine for the first three: they check that the parser and its error recovery never crash.

"Generated documents parse without errors" also fails on a grammar that accepts a token sequence its parser cannot follow. A typical case is an optional or repeated element at the end of a rule that can also start whatever follows it, so the parser takes the token greedily and fails a few tokens later. Such a failure is a real finding about the grammar even when users never write that input; the [worked example](/examples/finding-grammar-bugs) has one.

## Formatter properties

| Property                          | Input                            | Fails when                                      |
| --------------------------------- | -------------------------------- | ----------------------------------------------- |
| format is idempotent              | generated and corpus documents   | formatting the output changes it again          |
| format changes layout only        | generated and corpus documents   | the sequence of non-hidden tokens changes       |
| format never throws on broken input | mutated documents and token soup | the formatter throws                          |

`format` is any `(text) => string | Promise<string>`. `langiumFormatter(services, options)` wraps the language's Langium `Formatter` service, with four-space indentation unless `options` says otherwise.

## Language server properties

| Property                                       | Input                            | Fails when                                                          |
| ---------------------------------------------- | -------------------------------- | ------------------------------------------------------------------- |
| build, validation and completion never throw   | generated and broken documents   | linking, scoping, validation or completion at a random offset throws |

Langium catches an exception thrown by a validation check or while resolving a reference and reports it as a diagnostic whose message starts with "An error occurred", so the build itself never throws. The property fails on such a diagnostic too: a validator that reads `reference.ref` without checking that the reference resolved is the usual cause.
