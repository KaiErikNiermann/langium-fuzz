import * as fc from 'fast-check';
import { describe, expect, test } from 'vitest';
import { check } from '../examples/finding-grammar-bugs/check.ts';
import { grammarArbitrary, type GeneratedDocument, type Layout, type LexedToken } from '../src/index.ts';
import { EXPLOSIVE, GRAMMARS, services } from './grammars.ts';
import { sampleSync } from '../src/sample.ts';

const SEED = 4242;
const SAMPLES = 400;

function sample(arbitrary: fc.Arbitrary<GeneratedDocument>): GeneratedDocument[] {
  return sampleSync(arbitrary, { count: SAMPLES, seed: SEED });
}

/** For each `break`, how many `loop { … }` blocks enclose it. */
function loopDepthsAtBreaks(tokens: readonly LexedToken[]): number[] {
  const openers: string[] = [];
  const depths: number[] = [];
  for (const [index, token] of tokens.entries()) {
    if (token.text === 'break') {
      depths.push(openers.filter((opener) => opener === 'loop').length);
      continue;
    }
    if (token.text === '{') openers.push(tokens[index - 1]?.text ?? '');
    if (token.text === '}') openers.pop();
  }
  return depths;
}

/** Deepest nesting of parentheses in a token sequence. */
function parenthesisDepth(tokens: readonly LexedToken[]): number {
  let depth = 0;
  let deepest = 0;
  for (const token of tokens) {
    if (token.text === '(') {
      depth += 1;
      deepest = Math.max(deepest, depth);
    } else if (token.text === ')') {
      depth -= 1;
    }
  }
  return deepest;
}

describe('every generated document parses without errors', () => {
  const cases = Object.entries(GRAMMARS).flatMap(([name, grammar]) => (['space', 'noisy'] as Layout[]).map((layout) => ({ name, grammar, layout })));
  test.each(cases)('$name, $layout layout', async ({ grammar, layout }) => {
    const language = await services(grammar);
    const failures = sample(grammarArbitrary(language, { layout }).document)
      .map((doc) => ({ text: doc.text, result: language.parser.LangiumParser.parse(doc.text) }))
      .filter(({ result }) => result.lexerErrors.length + result.parserErrors.length > 0)
      .map(({ text }) => text);
    expect(failures).toEqual([]);
  });
});

describe('coverage', () => {
  test.each(Object.entries(GRAMMARS))('every keyword of %s appears', async (_name, grammar) => {
    const generated = grammarArbitrary(await services(grammar));
    const seen = new Set(sample(generated.document).flatMap((doc) => doc.tokens.map((token) => token.text)));
    expect(generated.vocabulary.keywords.filter((keyword) => !seen.has(keyword))).toEqual([]);
  });

  test('noisy layout prints comments of both kinds', async () => {
    const texts = sample(grammarArbitrary(await services(GRAMMARS.ITEMS), { layout: 'noisy' }).document).map((doc) => doc.text);
    expect(texts.some((text) => text.includes('/*'))).toBe(true);
    expect(texts.some((text) => text.includes('//'))).toBe(true);
  });

  test('unordered groups come out in both orders', async () => {
    const texts = sample(grammarArbitrary(await services(GRAMMARS.UNORDERED)).document).map((doc) => doc.text);
    expect(texts.some((text) => /public ! size/.test(text))).toBe(true);
    expect(texts.some((text) => /size \d+ public/.test(text))).toBe(true);
  });
});

describe('semantics', () => {
  test('a guarded alternative is generated only where its condition holds', async () => {
    const documents = sample(grammarArbitrary(await services(GRAMMARS.GUARDS)).document);
    const depths = documents.flatMap((doc) => loopDepthsAtBreaks(doc.tokens));
    expect(depths.length).toBeGreaterThan(0);
    expect(depths.filter((depth) => depth === 0)).toEqual([]);
  });

  test('the name pool feeds name assignments and cross-references', async () => {
    const names = ['alpha', 'beta'];
    const documents = sample(grammarArbitrary(await services(GRAMMARS.ITEMS), { names }).document);
    const identifiers = new Set(documents.flatMap((doc) => doc.tokens.filter((token) => token.type === 'ID').map((token) => token.text)));
    expect([...identifiers].toSorted((a, b) => a.localeCompare(b))).toEqual(names);
  });

  test('a name that is not a valid token is rejected', async () => {
    const language = await services(GRAMMARS.ITEMS);
    expect(() => grammarArbitrary(language, { names: ['item'] })).toThrow(/do not lex as ID/);
  });

  test('a depth budget below the entry rule height is rejected', async () => {
    const language = await services(GRAMMARS.ITEMS);
    expect(() => grammarArbitrary(language, { entry: 'Expr', maxDepth: 1 })).toThrow(/needs maxDepth >= /);
    expect(() => grammarArbitrary(language, { entry: 'Nope' })).toThrow(/no parser rule Nope/);
  });

  test('the depth budget bounds nesting', async () => {
    const generated = grammarArbitrary(await services(GRAMMARS.ITEMS), { entry: 'Expr', maxDepth: 5 });
    // Expr -> Bin -> Prim -> '(' Bin -> Prim -> INT: one parenthesis uses the whole budget of 5.
    const depths = sample(generated.document).map((doc) => parenthesisDepth(doc.tokens));
    expect(Math.max(...depths)).toBe(1);
  });
});

describe('shrinking', () => {
  test('a failure shrinks to a small document', async () => {
    const generated = grammarArbitrary(await services(GRAMMARS.ITEMS));
    const result = await check(
      fc.property(generated.document, (doc) => doc.tokens.every((token) => token.text !== '*')),
      { seed: SEED, numRuns: 2000 },
    );
    expect(result.failed).toBe(true);
    const [counterexample] = result.counterexample ?? [];
    expect(counterexample?.tokens.map((token) => token.text)).toEqual(['item', '_', '{', '0', '*', '0', ';', '}']);
  });
});

test('a grammar that recurses through nested loops gives documents of bounded size', async () => {
  // After the fix, 2000 documents at the default depth bias (medium) had at most 953 tokens.
  const generated = grammarArbitrary(await services(EXPLOSIVE), { checkTokens: false });
  const sizes = sampleSync(generated.document, { count: 300, seed: 1 }).map((doc) => doc.tokens.length);
  expect(Math.max(...sizes)).toBeLessThan(1000);
});
