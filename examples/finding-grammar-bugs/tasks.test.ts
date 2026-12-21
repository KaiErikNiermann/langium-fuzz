import { fuzzProperties } from 'langium-fuzz';
import { fuzzSuite } from 'langium-fuzz/vitest';
import { describe, expect, test, vi } from 'vitest';
import { check } from './check.ts';
import { fixedTarget, PARAMETERS, VARIANTS } from './variants.ts';

// The fixed language passes every standard property.
fuzzSuite('tasks language', fixedTarget);

describe('each planted bug is found', () => {
  test.each(Object.entries(VARIANTS))('%s', async (_name, variant) => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const failing: string[] = [];
      const properties = fuzzProperties(await variant.target());
      for (const { name, property } of properties) {
        const result = await check(property, PARAMETERS);
        if (result.failed) failing.push(name);
      }
      expect(failing).toContain(variant.finds);
    } finally {
      quiet.mockRestore();
    }
  });
});
