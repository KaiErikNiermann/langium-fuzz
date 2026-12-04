import fc from 'fast-check';
import { describe, test } from 'vitest';
import { fuzzProperties, type FuzzTarget } from './oracles.ts';

export interface FuzzSuiteOptions {
  /** Runs per property. Default: `LANGIUM_FUZZ_RUNS`, else 200. */
  readonly numRuns?: number;
  /**
   * Seed. Default: `LANGIUM_FUZZ_SEED`, else a fixed seed so CI is reproducible; set the variable
   * to `random` for a fresh seed per run (fast-check prints it on failure).
   */
  readonly seed?: number | 'random';
  /** Per-test timeout in milliseconds. Default 120000. */
  readonly timeout?: number;
}

const DEFAULT_SEED = 20_261_204;

function seedFrom(option: number | 'random' | undefined): number | undefined {
  const raw = option ?? process.env['LANGIUM_FUZZ_SEED'];
  if (raw === undefined) return DEFAULT_SEED;
  if (raw === 'random') return undefined;
  const seed = Number(raw);
  if (!Number.isSafeInteger(seed)) throw new TypeError(`langium-fuzz: LANGIUM_FUZZ_SEED must be an integer or "random", got ${String(raw)}`);
  return seed;
}

/** Registers one vitest test per standard property of {@link fuzzProperties}. */
export function fuzzSuite(name: string, target: FuzzTarget | (() => FuzzTarget | Promise<FuzzTarget>), options: FuzzSuiteOptions = {}): void {
  const numRuns = options.numRuns ?? Number(process.env['LANGIUM_FUZZ_RUNS'] ?? 200);
  const seed = seedFrom(options.seed);
  const parameters: fc.Parameters<unknown> = seed === undefined ? { numRuns } : { numRuns, seed };
  describe(name, async () => {
    const resolved = typeof target === 'function' ? await target() : target;
    for (const { name: property, property: check } of fuzzProperties(resolved)) {
      // The assertion is fc.assert, which throws with the shrunk counterexample.
      // eslint-disable-next-line sonarjs/assertions-in-tests
      test(
        property,
        async () => {
          await fc.assert(check as fc.IRawProperty<unknown[]>, parameters);
        },
        options.timeout ?? 120_000,
      );
    }
  });
}
