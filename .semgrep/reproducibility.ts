import fc from 'fast-check';

export function bad(): number {
  // ruleid: langium-fuzz-unseeded-randomness
  const index = Math.floor(Math.random() * 3);
  // ruleid: langium-fuzz-unseeded-randomness
  return index + Date.now();
}

export function good(): fc.Arbitrary<number> {
  // ok: langium-fuzz-unseeded-randomness
  return fc.integer({ min: 0, max: 2 });
}
