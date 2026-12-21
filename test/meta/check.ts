/** Run langium-fuzz on one generated grammar and report what went wrong, if anything. */
import { randomUUID } from 'node:crypto';
import { EmptyFileSystem, URI, type LangiumCoreServices } from 'langium';
import { createLangiumGrammarServices, createServicesForGrammar } from 'langium/grammar';
import { grammarArbitrary, inspectGrammarArbitrary, type Layout } from '../../src/index.ts';
import { sampleSync } from '../../src/sample.ts';

const meta = createLangiumGrammarServices(EmptyFileSystem).grammar;

/** Errors Langium's own validation reports for a grammar text (warnings and hints left out). */
export async function grammarErrors(text: string): Promise<readonly string[]> {
  const uri = URI.parse(`memory:/meta/${randomUUID()}.langium`);
  const document = meta.shared.workspace.LangiumDocumentFactory.fromString(text, uri);
  const { lexerErrors, parserErrors } = document.parseResult;
  const syntax = [...lexerErrors, ...parserErrors].map((error) => error.message);
  if (syntax.length > 0) return syntax;
  await meta.shared.workspace.DocumentBuilder.build([document], { validation: true });
  const errors = (document.diagnostics ?? [])
    .filter((diagnostic) => diagnostic.severity === 1)
    .map((diagnostic) => (typeof diagnostic.message === 'string' ? diagnostic.message : diagnostic.message.value));
  // Through the builder, so that the index forgets the grammar's rules too.
  await meta.shared.workspace.DocumentBuilder.update([], [uri]);
  return errors;
}

/** What happened to one layout of one grammar. */
export type LayoutOutcome =
  | { readonly kind: 'ok'; readonly dropped: number }
  /** langium-fuzz's documented refusal: no sampled document lexes back. */
  | { readonly kind: 'refused' }
  | { readonly kind: 'threw'; readonly message: string }
  | { readonly kind: 'unparsable'; readonly texts: readonly string[]; readonly errors: readonly string[] };

export type GrammarOutcome =
  | { readonly kind: 'invalid'; readonly errors: readonly string[] }
  /** Valid, but a rule uses one Chevrotain parsing method more than 255 times, so no parser can be built. */
  | { readonly kind: 'too-large' }
  | { readonly kind: 'checked'; readonly layouts: Readonly<Record<Layout, LayoutOutcome>> };

const REFUSAL = /none of 32 sampled documents lexes back/;
const LAYOUTS: readonly Layout[] = ['space', 'noisy'];

interface RuleStackParser {
  getRuleStack: () => number[];
  readonly wrapper: { readonly RULE_STACK: number[]; readonly RULE_STACK_IDX: number };
}

/**
 * Make `getRuleStack` return only the active rules.
 *
 * Langium 4.4.2 returns Chevrotain 13's whole `RULE_STACK` array, which keeps the entries of rules
 * that have returned, and keys unordered-group state by it: a parser that has parsed once can then
 * reject a valid document with two nested unordered groups. Same cause and fix as
 * https://github.com/eclipse-langium/langium/issues/2289.
 */
export function sliceRuleStack(parser: object): void {
  const patched = parser as RuleStackParser;
  patched.getRuleStack = () => patched.wrapper.RULE_STACK.slice(0, patched.wrapper.RULE_STACK_IDX + 1);
}

/** Generate `samples` documents per layout from the grammar and parse each with the grammar's own parser. */
export async function checkGrammar(text: string, samples = 30): Promise<GrammarOutcome> {
  const errors = await grammarErrors(text);
  if (errors.length > 0) return { kind: 'invalid', errors };
  let services: Awaited<ReturnType<typeof createServicesForGrammar>>;
  try {
    services = await createServicesForGrammar({ grammar: text });
  } catch (error) {
    if (error instanceof Error && error.message.includes('Invalid DSL Method idx value')) return { kind: 'too-large' };
    throw error;
  }
  sliceRuleStack(services.parser.LangiumParser);
  const layouts = {} as Record<Layout, LayoutOutcome>;
  for (const layout of LAYOUTS) layouts[layout] = checkLayout(services, layout, samples);
  return { kind: 'checked', layouts };
}

function checkLayout(services: LangiumCoreServices, layout: Layout, samples: number): LayoutOutcome {
  let texts: string[];
  try {
    texts = sampleSync(grammarArbitrary(services, { layout }).text, { count: samples, seed: 1 });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return REFUSAL.test(message) ? { kind: 'refused' } : { kind: 'threw', message };
  }
  const failures = texts
    .map((document) => ({ document, result: services.parser.LangiumParser.parse(document) }))
    .filter(({ result }) => result.lexerErrors.length + result.parserErrors.length > 0);
  if (failures.length === 0) return { kind: 'ok', dropped: inspectGrammarArbitrary(services, { layout }, samples).rejected };
  return {
    kind: 'unparsable',
    texts: failures.map(({ document }) => document),
    errors: failures.map(({ result }) => [...result.lexerErrors, ...result.parserErrors][0]?.message ?? ''),
  };
}
