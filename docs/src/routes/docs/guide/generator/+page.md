# The generator

`grammarArbitrary` turns a Langium language's grammar into a fast-check arbitrary of documents. The standard properties use it, and so can your own.

## grammarArbitrary

It reads the grammar Langium already holds at runtime (`services.Grammar`), so the generator follows every change to the grammar without a hand-written copy to keep in step. It walks the entry rule and handles alternatives, groups, unordered groups (`&`), cardinalities, assignments, cross-references, fragments, data type rules, actions, rule parameters with guard conditions (`<InLoop> 'break'`) and Langium 4 infix rules.

```ts
import type {LangiumServices} from 'langium/lsp';
declare const services: LangiumServices;
// ---cut---
import fc from 'fast-check';
import {grammarArbitrary} from 'langium-fuzz';

const generated = grammarArbitrary(services, {maxRepeat: 2});
fc.assert(
  fc.property(generated.text, (text) => {
    const result = services.parser.LangiumParser.parse(text);
    return result.parserErrors.length === 0;
  })
);
```

It returns:

- `text`: generated documents as strings;
- `document`: the same documents as `{text, tokens}`, with each token's type and the layout printed before it;
- `vocabulary`: the grammar's keywords, a value generator per terminal rule, and the separators the lexer hides, for building token soup;
- `warnings`: checks that had to be relaxed while building the generator.

Three things keep the documents valid and small:

- **Depth.** Each rule's minimal derivation height is computed up front. Every rule call spends one unit of a depth budget, so generation always ends, and fast-check's depth bias prefers the shallow alternatives as nesting grows.
- **Terminal values** come from each terminal's regular expression through `fc.stringMatching`. Lookaheads, lookbehinds and `\b`, which it cannot generate, are removed from the expression first.
- **The lexer check.** Each document is printed with separators and read back by the language's real lexer, and kept only when it gives exactly the generated token sequence. This drops identifiers that are keywords, tokens that merge, and comments that swallow the next token.

Shrinking is fast-check's own, so a failing document shrinks towards fewer, shorter and shallower parts.

## Options

| Option        | Default                       | Meaning                                                                                                                    |
| ------------- | ----------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `entry`       | the grammar's entry rule      | parser rule to start from                                                                                                  |
| `maxDepth`    | entry rule's height plus 10   | most nested rule calls in one document                                                                                     |
| `maxRepeat`   | `3`                           | most repetitions of a `*` or `+` element                                                                                   |
| `layout`      | `'space'`                     | `'space'` puts one space between tokens; `'noisy'` puts runs of whitespace and comments                                    |
| `terminals`   | from each terminal's regex    | value generators to use instead, by terminal rule name                                                                     |
| `names`       | none                          | a pool of names for `name=` assignments and cross-references, so that references often resolve                            |
| `checkTokens` | `true`                        | the lexer check; turn it off to see what the lexer disagrees with                                                          |
| `depthSize`   | `'small'`                     | fast-check's depth bias for alternatives and repetitions                                                                   |

A small name pool makes cross-references resolve, which is what reaches the linker and the scope provider:

```ts
import type {LangiumServices} from 'langium/lsp';
declare const services: LangiumServices;
// ---cut---
import {grammarArbitrary} from 'langium-fuzz';

grammarArbitrary(services, {names: ['a', 'b', 'c']});
```

Each name must lex as the terminal the assignment uses. A terminal whose regex is too permissive for real documents (an `ID` that admits a thousand characters) can get a smaller generator through `terminals`.

## Inspecting an arbitrary

`inspectGrammarArbitrary(services, options, samples)` samples the generator with the lexer check off and counts how many documents the check would drop:

```ts
import type {LangiumServices} from 'langium/lsp';
declare const services: LangiumServices;
// ---cut---
import {inspectGrammarArbitrary} from 'langium-fuzz';

const {samples, rejected, examples, warnings} = inspectGrammarArbitrary(
  services,
  {layout: 'noisy'},
  300
);
console.log(`${rejected}/${samples} dropped`, examples.slice(0, 3), warnings);
```

A high rate does not make results wrong, only generation slower. When no sampled document passes at all, `grammarArbitrary` throws instead of letting fast-check spin; see [Limits](/docs/guide/limits).

## Mutation

Grammar-valid documents rarely reach the parser's error recovery. Three helpers make broken input from valid input:

- `mutation(vocabulary)` is one text edit: insert a structural character or a keyword, delete or duplicate a span, move a line, or cut the document short;
- `mutated(base, vocabulary)` applies one to four of them to documents from `base`, which can be generated text, a corpus, or both;
- `tokenSoup(vocabulary)` is keywords, terminal values and separators in random order, with no grammar structure.

```ts
import type {LangiumServices} from 'langium/lsp';
declare const services: LangiumServices;
// ---cut---
import fc from 'fast-check';
import {grammarArbitrary, mutated, tokenSoup} from 'langium-fuzz';

const {text, vocabulary} = grammarArbitrary(services);
const broken = fc.oneof(mutated(text, vocabulary), tokenSoup(vocabulary));
```
