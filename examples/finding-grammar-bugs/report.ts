/**
 * Run the standard properties against each buggy variant of the tasks language and print what fails, with the
 * shrunk counterexample.
 *
 * Usage: node examples/finding-grammar-bugs/report.ts   (after `just build`; `langium-fuzz` resolves to dist/)
 */
import fc from 'fast-check';
import { fuzzProperties } from 'langium-fuzz';
import { PARAMETERS, VARIANTS } from './variants.ts';

// Langium logs every exception it catches; the report shows them as property failures instead.
console.error = () => {};

for (const [name, variant] of Object.entries(VARIANTS)) {
  const lines = [`${name}:`];
  const properties = fuzzProperties(await variant.target());
  for (const { name: property, property: check } of properties) {
    const result = await fc.check(check as fc.IRawProperty<unknown[]>, PARAMETERS);
    if (!result.failed) continue;
    const error = result.errorInstance instanceof Error ? result.errorInstance.message : String(result.errorInstance);
    lines.push(`  fails: ${property}`, `    counterexample: ${JSON.stringify(result.counterexample)}`, `    error: ${error.split('\n', 3).join('\n      ')}`);
  }
  process.stdout.write(lines.join('\n') + '\n');
}
