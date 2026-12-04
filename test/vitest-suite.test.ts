import { fuzzSuite } from '../src/vitest.ts';
import { GRAMMARS, services } from './grammars.ts';

fuzzSuite('fuzzSuite registers the standard properties', async () => ({ services: await services(GRAMMARS.GUARDS), lsp: true }), { numRuns: 50 });
