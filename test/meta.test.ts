/**
 * Stress-test langium-fuzz with generated grammars (test/meta/model.ts).
 *
 * Each grammar is valid and LL(1) by construction, so a generated document that its own parser
 * rejects is a langium-fuzz bug, not a grammar ambiguity. `LANGIUM_FUZZ_META_RUNS` and
 * `LANGIUM_FUZZ_META_SEED` set the number of grammars and the seed (`just fuzz-meta`).
 */
import fc from 'fast-check';
import { expect, test } from 'vitest';
import { checkGrammar } from './meta/check.ts';
import { grammarModel, printGrammar } from './meta/model.ts';

const RUNS = Number(process.env['LANGIUM_FUZZ_META_RUNS'] ?? 30);
const RAW_SEED = process.env['LANGIUM_FUZZ_META_SEED'] ?? '20261206';
const SEED = RAW_SEED === 'random' ? undefined : Number(RAW_SEED);
if (SEED !== undefined && !Number.isSafeInteger(SEED)) throw new TypeError(`LANGIUM_FUZZ_META_SEED must be an integer or "random", got ${RAW_SEED}`);
if (!Number.isSafeInteger(RUNS) || RUNS < 1)
  throw new TypeError(`LANGIUM_FUZZ_META_RUNS must be a positive integer, got ${String(process.env['LANGIUM_FUZZ_META_RUNS'])}`);

test('every document generated from a valid LL(1) grammar parses with that grammar', async () => {
  await fc.assert(
    fc.asyncProperty(grammarModel, async (model) => {
      const grammar = printGrammar(model);
      const outcome = await checkGrammar(grammar);
      fc.pre(outcome.kind !== 'too-large');
      // The model is meant to be valid by construction: an invalid grammar is a bug in test/meta.
      expect(outcome.kind === 'invalid' ? outcome.errors : [], grammar).toEqual([]);
      if (outcome.kind !== 'checked') return;
      for (const layout of Object.values(outcome.layouts)) {
        expect(['ok', 'refused'], `${grammar}\n${JSON.stringify(layout, undefined, 1)}`).toContain(layout.kind);
      }
    }),
    SEED === undefined ? { numRuns: RUNS } : { numRuns: RUNS, seed: SEED },
  );
}, 600_000);
