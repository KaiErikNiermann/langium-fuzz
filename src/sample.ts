/**
 * Synchronous sampling. `fc.sample` returns a promise since fast-check 5, and the generator has to sample while it
 * builds an arbitrary, which `grammarArbitrary` does synchronously.
 */
import * as fc from 'fast-check';
import { xorshift128plus } from 'pure-rand/generator/xorshift128plus';

/** `count` values of `arbitrary`, unbiased and the same for the same seed. */
export function sampleSync<T>(arbitrary: fc.Arbitrary<T>, { count, seed }: { readonly count: number; readonly seed: number }): T[] {
  const random = new fc.Random(xorshift128plus(seed));
  return Array.from({ length: count }, () => arbitrary.generate(random, undefined).value);
}
