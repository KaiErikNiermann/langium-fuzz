/** The buggy variants of the tasks language, each with one planted bug, and the fixed language. */
import { readFileSync } from 'node:fs';
import type { FuzzTarget } from 'langium-fuzz';
import { checkNeeds, checkNeedsBuggy, collapseWhitespace, createTasksServices, formatTasks } from './language.ts';

/** Fixed seed and run count, so the report and the test see the same counterexamples. */
export const PARAMETERS = { seed: 20_261_204, numRuns: 200 };

/** Real documents in the fixed syntax; the properties parse, mutate and format them too. */
const CORPUS_FILE = new URL('build.tasks', import.meta.url);
// A fixed file next to this module.
// eslint-disable-next-line security/detect-non-literal-fs-filename
export const corpus = [readFileSync(CORPUS_FILE, 'utf8')];

/** The language with all three bugs fixed. */
export async function fixedTarget(): Promise<FuzzTarget> {
  return { services: await createTasksServices('tasks-fixed.langium', checkNeeds), format: formatTasks, lsp: true, corpus };
}

/** One planted bug each; `finds` is the property that reports it. */
export const VARIANTS = {
  grammar: {
    finds: 'generated documents parse without errors',
    target: async (): Promise<FuzzTarget> => ({ services: await createTasksServices('tasks.langium', checkNeeds), format: formatTasks, lsp: true }),
  },
  validator: {
    finds: 'build, validation and completion never throw',
    target: async (): Promise<FuzzTarget> => ({ services: await createTasksServices('tasks-fixed.langium', checkNeedsBuggy), format: formatTasks, lsp: true }),
  },
  formatter: {
    finds: 'format changes layout only',
    target: async (): Promise<FuzzTarget> => ({
      services: await createTasksServices('tasks-fixed.langium', checkNeeds),
      format: collapseWhitespace,
      lsp: true,
    }),
  },
} as const;
