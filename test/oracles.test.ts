import type { AstNode, LangiumCoreServices, Reference } from 'langium';
import { createServicesForGrammar } from 'langium/grammar';
import { describe, expect, test, vi } from 'vitest';
import { check } from '../examples/finding-grammar-bugs/check.ts';
import { fuzzProperties, lex, type Format, type FuzzTarget } from '../src/index.ts';
import { GRAMMARS, LINES, services } from './grammars.ts';

const PARAMETERS = { seed: 7, numRuns: 150 };

async function outcomes(target: FuzzTarget): Promise<Record<string, boolean>> {
  const entries = await Promise.all(
    fuzzProperties(target).map(async ({ name, property }) => {
      const result = await check(property, PARAMETERS);
      return [name, !result.failed] as const;
    }),
  );
  return Object.fromEntries(entries);
}

/** Prints the token sequence of `text` one token per line, or back to back where newlines are not hidden. */
function canonicalFormat(language: LangiumCoreServices): Format {
  const separator = lex(language.parser.Lexer, '\n')?.length === 0 ? '\n' : '';
  return (text) => {
    const tokens = lex(language.parser.Lexer, text);
    return tokens === undefined ? text : tokens.map((token) => token.text).join(separator);
  };
}

/** Wraps services so that the parser throws when the input contains `trigger`. */
function throwingOn(language: LangiumCoreServices, trigger: string): LangiumCoreServices {
  const parser = language.parser.LangiumParser;
  const parse = (text: string): ReturnType<typeof parser.parse> => {
    if (text.includes(trigger)) throw new RangeError('planted parser crash');
    return parser.parse(text);
  };
  const faulty = new Proxy(parser, {
    get: (target, key, receiver) => (key === 'parse' ? parse : (Reflect.get(target, key, receiver) as unknown)),
  });
  return { ...language, parser: { ...language.parser, LangiumParser: faulty } };
}

/** A validation check that reads `parent.ref` without checking that the reference resolved. */
function dereferenceParent(node: AstNode): void {
  const parent = (node as AstNode & { parent?: Reference }).parent;
  if (parent === undefined) return;
  const target = parent.ref as AstNode;
  if (target.$type !== 'Item') throw new Error('unreachable: Item references only resolve to items');
}

describe('a correct language passes every property', () => {
  test.each(Object.entries(GRAMMARS))('%s', async (_name, grammar) => {
    const language = await services(grammar);
    const results = await outcomes({ services: language, format: canonicalFormat(language), lsp: true, corpus: [''] });
    expect(results).toEqual(Object.fromEntries(Object.keys(results).map((name) => [name, true])));
    expect(Object.keys(results)).toHaveLength(9);
  });
});

/** For the LINES grammar: one statement line per line, blanks trimmed, empty lines dropped, one final newline. */
const byLines: Format = (text) => {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== '');
  return lines.length === 0 ? '' : `${lines.join('\n')}\n`;
};

describe('newline tokens declared as layout', () => {
  test('a formatter that drops blank lines and ends the file with a newline changes layout only', async () => {
    const language = await services(LINES);
    const undeclared = await outcomes({ services: language, format: byLines });
    const declared = await outcomes({ services: language, format: byLines, layoutTokens: ['NL'] });
    expect(undeclared['format changes layout only']).toBe(false);
    expect(declared['format changes layout only']).toBe(true);
  });

  test('a formatter that joins two statement lines still changes more than layout', async () => {
    const language = await services(LINES);
    const results = await outcomes({ services: language, format: (text) => text.replaceAll(/\r?\n/g, ' '), layoutTokens: ['NL'] });
    expect(results['format changes layout only']).toBe(false);
  });
});

describe('each property catches its planted bug', () => {
  test('a parser crash on a keyword fails the totality properties', async () => {
    const language = await services(GRAMMARS.ITEMS);
    const results = await outcomes({ services: throwingOn(language, 'extends') });
    expect(results['parse never throws on token soup']).toBe(false);
    expect(results['parse never throws on mutated documents']).toBe(false);
    expect(results['parse never throws on arbitrary text']).toBe(true);
  });

  test('a formatter that keeps adding a newline is not idempotent', async () => {
    const language = await services(GRAMMARS.ITEMS);
    const results = await outcomes({ services: language, format: (text) => `${text}\n` });
    expect(results['format is idempotent']).toBe(false);
    expect(results['format changes layout only']).toBe(true);
  });

  test('a formatter that drops a token changes more than layout', async () => {
    const language = await services(GRAMMARS.ITEMS);
    const results = await outcomes({ services: language, format: (text) => text.replace(/;(?=[^;]*$)/, '') });
    expect(results['format changes layout only']).toBe(false);
  });

  test('a formatter that puts the document on one line lets a line comment swallow tokens', async () => {
    const language = await services(GRAMMARS.ITEMS);
    const results = await outcomes({ services: language, format: (text) => text.trim().replaceAll(/\s+/g, ' ') });
    expect(results['format changes layout only']).toBe(false);
  });

  test('a formatter that throws on broken input is caught', async () => {
    const language = await services(GRAMMARS.ITEMS);
    const format: Format = (text) => {
      if (language.parser.LangiumParser.parse(text).parserErrors.length > 0) throw new Error('planted formatter crash');
      return text;
    };
    const results = await outcomes({ services: language, format });
    expect(results['format never throws on broken input']).toBe(false);
    expect(results['format is idempotent']).toBe(true);
  });

  test('a corpus file that does not parse is reported', async () => {
    const language = await services(GRAMMARS.ITEMS);
    const results = await outcomes({ services: language, corpus: ['item a { 1 }'] });
    expect(results['corpus documents parse without errors']).toBe(false);
  });

  test('a validator that crashes on an unresolved reference is caught, though Langium reports it as a diagnostic', async () => {
    const language = await createServicesForGrammar({ grammar: GRAMMARS.ITEMS });
    language.validation.ValidationRegistry.register({ Item: dereferenceParent });
    const results = await outcomes({ services: language, lsp: true });
    expect(results['build, validation and completion never throw']).toBe(false);
  });

  test('an exception Langium only logs is caught: a document validator that throws outside a check', async () => {
    const language = await createServicesForGrammar({ grammar: GRAMMARS.ITEMS });
    Object.assign(language.validation.DocumentValidator, { validateAst: () => Promise.reject(new Error('planted validator crash')) });
    const results = await outcomes({ services: language, lsp: true });
    expect(results['build, validation and completion never throw']).toBe(false);
  });

  test('an exception Langium only logs is caught: reference candidates that throw during completion', async () => {
    const language = await createServicesForGrammar({ grammar: GRAMMARS.ITEMS });
    Object.assign(language.lsp.CompletionProvider ?? {}, {
      getReferenceCandidates: () => {
        throw new Error('planted completion crash');
      },
    });
    const results = await outcomes({ services: language, lsp: true });
    expect(results['build, validation and completion never throw']).toBe(false);
  });

  test('what Langium logs while the property runs stays out of stderr and goes into the failure', async () => {
    const language = await createServicesForGrammar({ grammar: GRAMMARS.ITEMS });
    language.validation.ValidationRegistry.register({ Item: dereferenceParent });
    const lsp = fuzzProperties({ services: language, lsp: true }).find(({ name }) => name.startsWith('build'));
    if (lsp === undefined) throw new Error('no language server property');
    const stderr = vi.spyOn(console, 'error');
    try {
      const result = await check(lsp.property, PARAMETERS);
      expect(stderr).not.toHaveBeenCalled();
      expect(result.failed).toBe(true);
      const message = result.errorInstance instanceof Error ? result.errorInstance.message : '';
      expect(message).toMatch(
        /^Langium logged an error[^]*An error occurred during validation: TypeError: Cannot read properties of undefined \(reading '\$type'\)[^]*dereferenceParent/,
      );
    } finally {
      stderr.mockRestore();
    }
  });

  test('a log from outside the property still reaches stderr while the property runs', async () => {
    const language = await services(GRAMMARS.ITEMS);
    const lsp = fuzzProperties({ services: language, lsp: true }).find(({ name }) => name.startsWith('build'));
    if (lsp === undefined) throw new Error('no language server property');
    const stderr = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const running = check(lsp.property, { seed: 7, numRuns: 20 });
      console.error('from elsewhere');
      const result = await running;
      expect(result.failed).toBe(false);
      expect(stderr.mock.calls).toEqual([['from elsewhere']]);
      expect(console.error).toBe(stderr);
    } finally {
      stderr.mockRestore();
    }
  });

  test('lsp mode needs full services', async () => {
    const language = await services(GRAMMARS.ITEMS);
    const core: LangiumCoreServices = { ...language };
    Reflect.deleteProperty(core, 'lsp');
    expect(() => fuzzProperties({ services: core, lsp: true })).toThrow(/needs LangiumServices/);
  });
});
