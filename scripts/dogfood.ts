/**
 * Sample the generator on real `.langium` grammars and report what it found.
 *
 * For each grammar and layout: how many of 300 generated documents fail to parse (a grammar the
 * parser cannot follow, or a generator bug), how many the lexer filter drops, and the warnings.
 * Services come from the grammar alone, so a custom TokenBuilder or Lexer is not in play.
 *
 * Usage: node scripts/dogfood.ts path/to/a.langium [more.langium ...]
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { createServicesForGrammar } from 'langium/grammar';
import { grammarArbitrary, inspectGrammarArbitrary, type Layout } from '../src/index.ts';
import { sampleSync } from '../src/sample.ts';

const SAMPLES = 300;
const LAYOUTS: readonly Layout[] = ['space', 'noisy'];

function preview(text: string): string {
  return JSON.stringify(text.slice(0, 240));
}

for (const file of process.argv.slice(2)) {
  // The paths are this script's own command-line arguments.
  // eslint-disable-next-line security/detect-non-literal-fs-filename
  const language = await createServicesForGrammar({ grammar: readFileSync(file, 'utf8') });
  for (const layout of LAYOUTS) {
    const label = `${path.basename(file)} (${layout})`;
    try {
      const generated = grammarArbitrary(language, { layout });
      const inspection = inspectGrammarArbitrary(language, { layout }, SAMPLES);
      const failures: string[] = [];
      const texts = sampleSync(generated.text, { count: SAMPLES, seed: 1 });
      for (const text of texts) {
        const result = language.parser.LangiumParser.parse(text);
        const [first] = [...result.lexerErrors, ...result.parserErrors];
        if (first !== undefined) failures.push(`${preview(text)}\n      ${first.message}`);
      }
      const report = [
        `${label}: ${String(failures.length)}/${String(SAMPLES)} do not parse, ${String(inspection.rejected)}/${String(SAMPLES)} dropped by the lexer filter`,
        ...generated.warnings.map((warning) => `  warning: ${warning}`),
        ...failures.slice(0, 3).map((failure) => `  does not parse: ${failure}`),
        ...inspection.examples.slice(0, 2).map((text) => `  dropped: ${preview(text)}`),
      ];
      process.stdout.write(report.join('\n') + '\n');
    } catch (error) {
      process.stdout.write(`${label}: ${error instanceof Error ? error.message : String(error)}\n`);
      process.exitCode = 1;
    }
  }
}
