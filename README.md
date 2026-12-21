# langium-fuzz

Grammar-based fuzzing for [Langium](https://langium.org) languages: [fast-check](https://fast-check.dev) arbitraries derived from the language's own grammar, plus a standard set of parser, formatter and LSP properties.

A hand-written generator re-encodes the grammar and drifts from it as the grammar changes. This library reads the grammar Langium already has at runtime (`services.Grammar`), so the generator follows every grammar change, and it checks each generated document against the language's real lexer.

## What it generates

`grammarArbitrary(services, options)` walks the entry rule and returns:

- `document`: a generated document, as `{ text, tokens }`;
- `text`: the same, as text only;
- `vocabulary`: keywords, terminal value generators and separators, for token-soup inputs;
- `warnings`: checks that had to be relaxed (see below).

It handles alternatives, groups, unordered groups (`&`), cardinalities, assignments, cross-references, fragments, data type rules, actions, rule parameters with guard conditions (`<InLoop> 'break'`) and Langium 4 infix rules.

- **Depth.** Each rule's minimal derivation height is computed up front. Every rule call spends one unit of a depth budget (`maxDepth`, by default the entry rule's height plus 10), so generation always terminates. Alternatives are ordered by height, and fast-check's depth bias prefers the shallow ones as nesting grows.
- **Shrinking.** It is fast-check's own, so a failure shrinks to a small document. For example, "no document contains `*`" shrank to `item _ { 0 * 0 ; }`.
- **Terminal values.** These come from the terminal regex through `fc.stringMatching`. Lookaheads, lookbehinds and `\b`/`\B`, which `fc.stringMatching` cannot generate, are removed from the regex. The language's lexer then rejects any value it does not read back as the same token.
- **Lexer filter.** Each document is printed with separators the lexer hides: a space by default, or runs of whitespace and comment samples with `layout: 'noisy'`. A document is kept only when the lexer reads it back as exactly the generated token sequence. This removes identifiers that collide with keywords, tokens that merge, and comments that swallow the next token.
- **Hang guard.** If no sampled document passes the lexer filter (for example under a custom `TokenBuilder`), construction throws instead of hanging. `inspectGrammarArbitrary` measures how much the filter drops.

Options:

- `entry`: the rule to start from;
- `maxDepth`, `maxRepeat`: the size limits;
- `layout`: `'space'` or `'noisy'`;
- `terminals`: generators to use instead of a terminal's regex, keyed by rule name;
- `names`: a name pool for `name=` assignments and cross-references, so that references often resolve;
- `checkTokens`: turns the lexer filter on or off;
- `depthSize`: the depth bias.

## The standard properties

`fuzzProperties(target)` returns named fast-check properties. `langium-fuzz/vitest` registers them as vitest tests:

```ts
import { fuzzSuite } from 'langium-fuzz/vitest';
import { langiumFormatter } from 'langium-fuzz';
import { readFileSync, readdirSync } from 'node:fs';
import { EmptyFileSystem } from 'langium';
import { createMyLanguageServices } from '../src/language/my-language-module.js';

const corpus = readdirSync('test/corpus').map((file) => readFileSync(`test/corpus/${file}`, 'utf8'));

fuzzSuite('my-language', () => {
  const services = createMyLanguageServices(EmptyFileSystem).MyLanguage;
  return { services, format: langiumFormatter(services), lsp: true, corpus };
});
```

| Property                                     | Input                                                                                            | Fails when                                                  |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------ | ----------------------------------------------------------- |
| parse never throws on arbitrary text         | any string, lone surrogates included                                                             | the parser throws                                           |
| parse never throws on token soup             | keywords, terminal values and separators in random order                                         | the parser throws                                           |
| parse never throws on mutated documents      | generated and corpus documents with 1-4 edits (insert, delete, duplicate, move a line, truncate) | the parser throws                                           |
| generated documents parse without errors     | grammar-derived documents                                                                        | any lexer or parser error                                   |
| corpus documents parse without errors        | `corpus`                                                                                         | any lexer or parser error                                   |
| format is idempotent                         | generated and corpus documents                                                                   | `format(format(x)) !== format(x)`                           |
| format changes layout only                   | generated and corpus documents                                                                   | the non-hidden token sequence changes                       |
| format never throws on broken input          | mutated documents and token soup                                                                 | the formatter throws                                        |
| build, validation and completion never throw | generated and broken documents                                                                   | linking, validation or completion at a random offset throws |

Langium catches an exception thrown by a validation check or a scope provider, logs it and reports it as a diagnostic starting with "An error occurred"; some it only logs. The last property fails on either, keeps those logs out of stderr while it runs, and puts the first one in the failure.

Unless `generator.layout` is set, half the generated documents use the noisy layout, so the formatter and LSP properties also see comments, tabs and line breaks between tokens.

The formatter properties need `format`. Use `langiumFormatter(services)` for a Langium `Formatter` service, or pass any `(text) => string | Promise<string>`. The last property needs `lsp: true` and full `LangiumServices`.

Where a line break is a token rather than hidden (a newline that ends a statement, as in shell-like languages), a formatter that adds the final newline or drops blank lines changes the non-hidden tokens. Name such token types in `layoutTokens` (e.g. `['NL']`): "format changes layout only" then ignores them at the start and end of the document and reads each run of them as one, so it still fails when the formatter joins two statements or splits one.

Runs and seed: `LANGIUM_FUZZ_RUNS` (default 200) and `LANGIUM_FUZZ_SEED`. The seed is fixed by default so CI is reproducible; `random` gives a fresh seed per run.

A failing property throws the shrunk counterexample with the oracle's error as its `cause`; vitest prints that cause under "Caused by" in the failure summary on stderr.

ESLint's `sonarjs/no-empty-test-file` cannot see the tests `fuzzSuite` registers and reports the file before its first line, where no inline comment reaches. Turn the rule off for the fuzz test file in the ESLint config instead.

"Generated documents parse without errors" also reports grammars that accept a token sequence their LL parser cannot follow. One example is an optional trailing element that greedily consumes the start of the next repetition: in `D: a=Name ('left' b=Name?)`, the parse of `x left y left z` is ambiguous at `y`. Such a report is a real finding about the grammar, even when users never write that input.

## Limits

- Generation follows the grammar, not a custom `TokenBuilder` or `Lexer` (indentation-aware or multi-mode lexing, or tokens added in code). The lexer filter still checks every document against the real lexer, and warnings and `inspectGrammarArbitrary` show what that costs.
- A terminal regex with a lookahead that constrains the following text (`/\$\w+(?=\s*:)/`) cannot be checked on its own. It is checked in context only, and a warning names it. The noisy layout keeps the separator after such a terminal within what its lookahead allows, and never prints a comment where the token before it would absorb it.
- Cross-references are syntactic: a referenced name resolves only when it comes from the `names` pool and is also declared somewhere in the document.
- "Format changes layout only" compares non-hidden tokens, so a formatter that drops a comment passes it.

## Using it before it is on npm

Pack it into a project and depend on the tarball:

```sh
just vendor ../my-language        # writes ../my-language/vendor/langium-fuzz-X.Y.Z.tgz
```

Then add `"langium-fuzz": "file:vendor/langium-fuzz-X.Y.Z.tgz"` to the project's `devDependencies`.

It uses the project's own `langium` (`^4.5.0`) and `fast-check` (`^5.0.1`), plus `vitest` (`^5.1.2`) for `langium-fuzz/vitest` only, and needs Node `^22.22.2`, `^24.15.0` or `>=26`. It is ESM only; TypeScript projects need `moduleResolution` `node16`, `nodenext` or `bundler`. Importing it with a Langium before 4 or a fast-check before 5 throws, and with any other version outside those ranges prints a `LANGIUM_FUZZ_PEER` warning. The documentation's installation page has the details.

The documentation's "Integrating into a project" guide covers adding a suite to an existing language, replacing a hand-written fuzzer, triaging the first failures, and when langium-fuzz is not worth adding.

## Development

`just check` runs formatting, lint, type-check, the tests and the build; the pre-push hook runs it too (`git config core.hooksPath .githooks`). `just dogfood path/to/grammar.langium` samples the generator on a grammar and reports parse failures, lexer rejections and warnings.

## License

MIT, see [LICENSE](LICENSE).
