import * as fc from 'fast-check';
import type { LangiumCoreServices, LangiumDocument } from 'langium';
import type { LangiumServices } from 'langium/lsp';
import { clearDocuments, parseHelper } from 'langium/test';
import { TextDocument } from 'vscode-languageserver-textdocument';
import type { Diagnostic, FormattingOptions } from 'vscode-languageserver-types';
import { grammarArbitrary, type GrammarArbitraryOptions } from './generate.ts';
import { lex, sameTokens, withoutLayout } from './lexing.ts';
import { withErrorLog } from './logged.ts';
import { mutated, tokenSoup } from './mutate.ts';

/** Formats a document's text; return the input unchanged when there is nothing to do. */
export type Format = (text: string) => string | Promise<string>;

export interface FuzzTarget {
  /** The language's services, from its generated module or `createServicesForGrammar`. */
  readonly services: LangiumCoreServices;
  /** Options for the grammar-derived generator. */
  readonly generator?: GrammarArbitraryOptions;
  /** Real documents of the language, used as seeds for mutation. */
  readonly corpus?: readonly string[];
  /** The language's formatter; enables the formatter oracles. See {@link langiumFormatter}. */
  readonly format?: Format;
  /**
   * Non-hidden token types that are layout as well, such as a newline token that ends a
   * statement. "format changes layout only" lets the formatter add or remove them at the start
   * and end of the document and change a run of them to a run of another length, but not add one
   * between two other tokens or remove the last one between them.
   */
  readonly layoutTokens?: readonly string[];
  /**
   * Also build documents through the workspace (linking, scoping, validation) and ask for
   * completion at a random offset, checking that none of it throws. Needs full LSP services.
   */
  readonly lsp?: boolean;
}

/**
 * A standard property, synchronous or asynchronous, over a document (and an offset for completion). One type rather than
 * a union, so that `fc.assert(property)` and `fc.check(property)` accept it as it is.
 */
export type FuzzProperty = fc.IRawProperty<[string] | [string, number]>;

export interface NamedProperty {
  readonly name: string;
  readonly property: FuzzProperty;
}

function describeErrors(text: string, errors: readonly { readonly message: string }[]): string {
  const messages = errors.map((error) => '  ' + error.message);
  return [JSON.stringify(text), ...messages].join('\n');
}

/** Throws when `text` does not parse cleanly. */
function parseCleanly(services: LangiumCoreServices, text: string): void {
  const result = services.parser.LangiumParser.parse(text);
  const errors = [...result.lexerErrors, ...result.parserErrors];
  if (errors.length > 0) throw new Error(`generated document does not parse:\n${describeErrors(text, errors)}`);
}

/** Parses `text` and ignores the diagnostics: only a throw fails. */
function parseTotal(services: LangiumCoreServices, text: string): void {
  services.parser.LangiumParser.parse(text);
}

function tokensOf(services: LangiumCoreServices, text: string, role: string): readonly { text: string; type: string }[] {
  const tokens = lex(services.parser.Lexer, text);
  if (tokens === undefined) throw new Error(`${role} does not lex: ${JSON.stringify(text)}`);
  return tokens;
}

function hasLsp(services: LangiumCoreServices): services is LangiumServices {
  return 'lsp' in services;
}

async function withDocument<T>(services: LangiumCoreServices, text: string, use: (document: LangiumDocument) => Promise<T>): Promise<T> {
  const document = await parseHelper(services)(text, { validation: true });
  try {
    return await use(document);
  } finally {
    await clearDocuments(services, [document]);
  }
}

const DEFAULT_FORMATTING: FormattingOptions = { tabSize: 4, insertSpaces: true };

/** A {@link Format} that runs the language's Langium `Formatter` service. */
export function langiumFormatter(services: LangiumServices, options: FormattingOptions = DEFAULT_FORMATTING): Format {
  const formatter = services.lsp.Formatter;
  if (formatter === undefined) throw new Error('langium-fuzz: the language has no Formatter service');
  return (text) =>
    withDocument(services, text, async (document) => {
      const edits = await formatter.formatDocument(document, { textDocument: { uri: document.uri.toString() }, options });
      return TextDocument.applyEdits(TextDocument.create(document.uri.toString(), 'text', 0, text), edits);
    });
}

function formatterProperties(
  services: LangiumCoreServices,
  format: Format,
  { valid, broken, layoutTokens }: { readonly valid: fc.Arbitrary<string>; readonly broken: fc.Arbitrary<string>; readonly layoutTokens: readonly string[] },
): NamedProperty[] {
  const layout = new Set(layoutTokens);
  const significant = (text: string, role: string): readonly { text: string; type: string }[] => withoutLayout(tokensOf(services, text, role), layout);
  return [
    {
      name: 'format is idempotent',
      property: fc.asyncProperty(valid, async (text) => {
        const once = await format(text);
        const twice = await format(once);
        if (once !== twice)
          throw new Error(
            `format(format(x)) != format(x)\n  x:     ${JSON.stringify(text)}\n  once:  ${JSON.stringify(once)}\n  twice: ${JSON.stringify(twice)}`,
          );
      }),
    },
    {
      name: 'format changes layout only',
      property: fc.asyncProperty(valid, async (text) => {
        const formatted = await format(text);
        if (!sameTokens(significant(text, 'input'), significant(formatted, 'formatted output'))) {
          throw new Error(`format changed the token sequence\n  x:         ${JSON.stringify(text)}\n  formatted: ${JSON.stringify(formatted)}`);
        }
      }),
    },
    {
      name: 'format never throws on broken input',
      property: fc.asyncProperty(broken, async (text) => {
        await format(text);
      }),
    },
  ];
}

/**
 * Langium catches an exception thrown by a validation check or while resolving a reference and reports it as a
 * diagnostic whose message starts with this text (`ValidationRegistry.handleException`, `DefaultLinker`), so the
 * build itself never throws. It also logs each one with `console.error`, and some exceptions only that way: one
 * thrown by `DocumentValidator.validateAst` outside a check, or by `getReferenceCandidates` during completion. The
 * property therefore fails on either sign, and keeps the logs out of stderr while it runs.
 */
const SWALLOWED_EXCEPTION = 'An error occurred ';

function messageText(diagnostic: Diagnostic): string {
  return typeof diagnostic.message === 'string' ? diagnostic.message : diagnostic.message.value;
}

function lspProperties(services: LangiumCoreServices, inputs: fc.Arbitrary<string>): NamedProperty[] {
  if (!hasLsp(services)) throw new Error('langium-fuzz: `lsp: true` needs LangiumServices (with `lsp`), not core services');
  const completion = services.lsp.CompletionProvider;
  return [
    {
      name: 'build, validation and completion never throw',
      property: fc.asyncProperty(inputs, fc.nat(), async (text, offset) => {
        const { value: swallowed, log } = await withErrorLog(() =>
          withDocument(services, text, async (document) => {
            const diagnostic = (document.diagnostics ?? []).map((each) => messageText(each)).find((message) => message.startsWith(SWALLOWED_EXCEPTION));
            if (completion !== undefined) {
              const position = document.textDocument.positionAt(offset % (text.length + 1));
              await completion.getCompletion(document, { textDocument: { uri: document.uri.toString() }, position });
            }
            return diagnostic;
          }),
        );
        const [first] = log;
        if (first !== undefined) {
          const more = log.length > 1 ? ` (and ${String(log.length - 1)} more)` : '';
          throw new Error(`Langium logged an error${more}: ${first}`);
        }
        if (swallowed !== undefined) throw new Error(`Langium caught an exception: ${swallowed}`);
      }),
    },
  ];
}

/**
 * The standard properties for a Langium language.
 *
 * Always: the parser never throws on arbitrary text, on token soup, on mutated generated documents
 * or mutated corpus files; and documents generated from the grammar parse without errors. With
 * `format`: idempotence, layout-only changes, no throw on broken input. With `lsp`: building,
 * validating and completing never throw.
 */
export function fuzzProperties(target: FuzzTarget): NamedProperty[] {
  const { services } = target;
  const generated = grammarArbitrary(services, target.generator);
  const { vocabulary } = generated;
  // Without a layout chosen, half the documents carry comments and odd whitespace: a formatter or a validator that
  // mishandles hidden tokens never sees one in single-space documents.
  const documents =
    target.generator?.layout === undefined
      ? fc.oneof(generated.text, grammarArbitrary(services, { ...target.generator, layout: 'noisy' }).text)
      : generated.text;
  const corpus = target.corpus ?? [];
  const seeds = corpus.length > 0 ? fc.oneof(documents, fc.constantFrom(...corpus)) : documents;
  const broken = fc.oneof(mutated(seeds, vocabulary), tokenSoup(vocabulary));
  const properties: NamedProperty[] = [
    {
      name: 'parse never throws on arbitrary text',
      property: fc.property(fc.string({ unit: 'binary', maxLength: 400 }), (text) => {
        parseTotal(services, text);
      }),
    },
    {
      name: 'parse never throws on token soup',
      property: fc.property(tokenSoup(vocabulary), (text) => {
        parseTotal(services, text);
      }),
    },
    {
      name: 'parse never throws on mutated documents',
      property: fc.property(mutated(seeds, vocabulary), (text) => {
        parseTotal(services, text);
      }),
    },
    {
      name: 'generated documents parse without errors',
      property: fc.property(documents, (text) => {
        parseCleanly(services, text);
      }),
    },
  ];
  if (corpus.length > 0) {
    properties.push({
      name: 'corpus documents parse without errors',
      property: fc.property(fc.constantFrom(...corpus), (text) => {
        parseCleanly(services, text);
      }),
    });
  }
  if (target.format !== undefined)
    properties.push(...formatterProperties(services, target.format, { valid: seeds, broken, layoutTokens: target.layoutTokens ?? [] }));
  if (target.lsp === true) properties.push(...lspProperties(services, fc.oneof(documents, broken)));
  return properties;
}
