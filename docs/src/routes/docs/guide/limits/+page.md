# Limits

What the generator cannot produce, what the standard properties cannot see, and what to do when the lexer check drops most documents.

## What the generator cannot produce

- **Lexing that is not in the grammar.** The generator follows the grammar's terminal rules, not a custom `TokenBuilder` or `Lexer`: indentation-aware lexing, lexer modes, or tokens added in code. The lexer check still reads every document with the real lexer, so what the generator gets wrong is dropped, not reported as a bug; `inspectGrammarArbitrary` shows how much.
- **Terminals that depend on what follows.** A terminal whose regex has a lookahead about the next characters, such as `/\$\w+(?=\s*:)/`, cannot be checked on its own. It is checked in the context of a whole document only, and a warning names it.
- **Meaningful programs.** Cross-references are syntactic: a reference resolves only when its name comes from the `names` pool and the same name is also declared somewhere in the document. Nothing makes declarations come before uses, or types line up.

## What the properties cannot see

- "Format changes layout only" compares non-hidden tokens, so a formatter that drops or moves a comment passes it.
- The language server property checks that nothing throws, not that diagnostics, completion items or scopes are right. A property of your own over `grammarArbitrary` covers those.

## Filter rejection

The lexer check drops a document whose text the lexer reads differently from the token sequence it was generated as. Rates in the tens of percent are common with the noisy layout on grammars whose terminals look at their context: one grammar of a real language server lost 203 of 300 noisy documents and 9 of 300 single-space ones. A high rate makes generation slower, not results wrong.

When no sample out of 32 passes the check, `grammarArbitrary` throws an error saying "none of 32 sampled documents lexes back" instead of leaving fast-check to search forever. To find out why:

1. run `inspectGrammarArbitrary` and read its `examples`, the documents that were dropped;
2. lex one of them with `lex(services.parser.Lexer, text)` and compare with what the grammar suggests;
3. give the offending terminal a narrower generator through `terminals`, or set `layout: 'space'` if comments are what breaks it.
