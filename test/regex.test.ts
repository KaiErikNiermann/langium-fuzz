import { describe, expect, test } from 'vitest';
import { grammarArbitrary, inspectGrammarArbitrary } from '../src/index.ts';
import { generable } from '../src/regex.ts';
import { ABSORBING, LOOKAHEAD_AFTER, LOOKAROUND, MERGING, SHADOWED, services } from './grammars.ts';
import { sampleSync } from '../src/sample.ts';

type Language = Awaited<ReturnType<typeof services>>;

/** 300 noisy-layout documents of the language, after checking that none of its attempts was rejected. */
function noisyTexts(language: Language): string[] {
  expect(inspectGrammarArbitrary(language, { layout: 'noisy' }, 300).rejected).toBe(0);
  return sampleSync(grammarArbitrary(language, { layout: 'noisy' }).text, { count: 300, seed: 1 });
}

describe('generable', () => {
  test.each([
    [/#[0-9a-f]{3}(?![0-9a-z])/, '#[0-9a-f]{3}'],
    [/\$[a-z]+(?=[ \t]*:)/, String.raw`\$[a-z]+`],
    [/(?<!a)b(?=(?!c)d)e/, 'be'],
    [/\b[a-z]+\B/u, '[a-z]+'],
    // A fixture taken from a real grammar (vscode-ott's ELEMENT_STRING), never run on input.

    [/((?!::)[^\s,]|\[(?!\[))+/, String.raw`([^\s,]|\[)+`],
  ])('%s drops its assertions', (regex, source) => {
    const result = generable(regex);
    expect(result.regex.source).toBe(source);
    expect(result.regex.flags).toBe(regex.flags);
    expect(result.exact).toBe(false);
  });

  test('a regex without assertions is kept as it is', () => {
    const regex = /ab?c/u;
    expect(generable(regex)).toEqual({ regex, exact: true });
  });
});

describe('terminals with lookarounds', () => {
  test('generate documents that parse, and say which terminal is only checked in context', async () => {
    const language = await services(LOOKAROUND);
    const generated = grammarArbitrary(language);
    expect(generated.warnings).toEqual([expect.stringMatching(/^KEY: no sampled value lexes on its own \(its regex has lookarounds\)/)]);
    const texts = sampleSync(generated.text, { count: 300, seed: 1 });
    const failures = texts.filter((text) => {
      const result = language.parser.LangiumParser.parse(text);
      return result.lexerErrors.length + result.parserErrors.length > 0;
    });
    expect(failures).toEqual([]);
    expect(texts.some((text) => text.includes('#'))).toBe(true);
  });

  test('inspection counts what the lexer filter drops', async () => {
    const inspection = inspectGrammarArbitrary(await services(LOOKAROUND), { layout: 'noisy' }, 200);
    expect(inspection.samples).toBe(200);
    expect(inspection.rejected).toBeGreaterThanOrEqual(0);
    expect(inspection.rejected).toBeLessThan(200);
    expect(inspection.warnings).toHaveLength(1);
  });

  test('noisy layout keeps the layout after a lookahead terminal within what its lookahead allows', async () => {
    const language = await services(LOOKAROUND);
    const texts = noisyTexts(language);
    // The rest of the document stays noisy: comments and newlines still appear elsewhere.
    expect(texts.some((text) => text.includes('//'))).toBe(true);
    expect(texts.some((text) => /;\s*\n/.test(text))).toBe(true);
  });
});

test.each([
  ['does not print a comment where the token before it would absorb it', ABSORBING],
  ['repairs the layout before a lookahead terminal, with what follows it as context', LOOKAHEAD_AFTER],
])('noisy layout %s', async (_, grammar) => {
  const language = await services(grammar);
  const texts = noisyTexts(language);
  expect(texts.some((text) => text.includes('%'))).toBe(true);
});

test('inspection keeps the per-terminal filters, so it counts only what the document filter drops', async () => {
  // An ID value such as `8a` lexes as INT `8` plus ID `a`; the ID filter removes it before any document is built.
  expect(inspectGrammarArbitrary(await services(SHADOWED), {}, 300).rejected).toBe(0);
});

test('a grammar whose documents never lex back fails fast instead of hanging', async () => {
  const language = await services(MERGING);
  expect(() => grammarArbitrary(language)).toThrow(/none of 32 sampled documents lexes back/);
  expect(inspectGrammarArbitrary(language, {}, 50).rejected).toBe(50);
});
