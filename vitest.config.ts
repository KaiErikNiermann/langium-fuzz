import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const source = (file: string): string => fileURLToPath(new URL(file, import.meta.url));

export default defineConfig({
  // The examples import the package by name, as a project that depends on it would; resolve that to the sources.
  resolve: {
    alias: [
      { find: /^langium-fuzz\/vitest$/, replacement: source('src/vitest.ts') },
      { find: /^langium-fuzz$/, replacement: source('src/index.ts') },
    ],
  },
  test: { include: ['test/**/*.test.ts', 'examples/**/*.test.ts'], testTimeout: 120_000 },
});
