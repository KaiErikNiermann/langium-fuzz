import * as fc from 'fast-check';
import { AstUtils, GrammarAST, GrammarUtils, type Grammar, type Lexer } from 'langium';
import { checkPeers } from './compat.ts';
import { Heights, isExpandable, type ExpandableRule } from './heights.ts';
import { lex, lexesAs, lexesAsHidden, sameTokens, startsWithTokens, type LexedToken } from './lexing.ts';
import { generable } from './regex.ts';
import { sampleSync } from './sample.ts';

// Every entry point (the package root, `langium-fuzz/vitest`) loads this module, so the peer check runs on import.
checkPeers();

/** One token of a generated document, with the layout (whitespace, comments) printed before it. */
export interface GeneratedToken extends LexedToken {
  readonly lead: string;
}

/** A generated document: its text and the token sequence it was printed from. */
export interface GeneratedDocument {
  readonly text: string;
  readonly tokens: readonly GeneratedToken[];
}

/**
 * How tokens are separated.
 *
 * - `space`: one separator the lexer hides (a space, else a newline, else nothing).
 * - `noisy`: random runs of whitespace and samples of the grammar's hidden terminals (comments).
 */
export type Layout = 'space' | 'noisy';

export interface GrammarArbitraryOptions {
  /** Parser rule to start from. Default: the grammar's entry rule. */
  readonly entry?: string;
  /** Most nested rule expansions in one document. Default: the entry rule's height plus 10. */
  readonly maxDepth?: number;
  /** Most repetitions of a `*` or `+` element. Default 3. */
  readonly maxRepeat?: number;
  /** Default `space`. */
  readonly layout?: Layout;
  /** Replacement value generators for terminal rules, by rule name (e.g. a small `ID` pool). */
  readonly terminals?: Readonly<Record<string, fc.Arbitrary<string>>>;
  /**
   * Names used for `name=` assignments and cross-references whose token is a terminal rule, so
   * that generated references often resolve. Each must lex as that terminal.
   */
  readonly names?: readonly string[];
  /**
   * Drop samples whose text the language's lexer reads as a different token sequence (an `ID`
   * that is a keyword, two tokens that merge without a separator). Default true; turn off to see
   * what the lexer disagrees with, see {@link inspectGrammarArbitrary}.
   */
  readonly checkTokens?: boolean;
  /** fast-check depth bias for alternatives, optional elements and repetitions. Default `medium`. */
  readonly depthSize?: fc.DepthSize;
}

/** Arbitraries derived from a Langium grammar. */
export interface GrammarArbitrary {
  readonly document: fc.Arbitrary<GeneratedDocument>;
  readonly text: fc.Arbitrary<string>;
  /** Keyword and terminal samples plus separators, for token-soup inputs. */
  readonly vocabulary: Vocabulary;
  /** Checks that had to be relaxed while building, e.g. a terminal that only lexes in context. */
  readonly warnings: readonly string[];
}

/** How often the language's lexer disagrees with the generator, measured without the filter. */
export interface GrammarInspection {
  readonly samples: number;
  /** Documents the lexer reads as a different token sequence (or rejects); these are filtered out. */
  readonly rejected: number;
  readonly examples: readonly string[];
  readonly warnings: readonly string[];
}

export interface Vocabulary {
  readonly keywords: readonly string[];
  /** Value generators of the non-hidden terminal rules, by rule name. */
  readonly terminals: ReadonlyMap<string, fc.Arbitrary<string>>;
  /** Text the lexer hides: whitespace and comment samples. */
  readonly separator: fc.Arbitrary<string>;
}

type Tokens = readonly GeneratedToken[];
type TokensArb = fc.Arbitrary<Tokens>;
type Env = ReadonlyMap<string, boolean>;

interface Context {
  /** Rule expansions still allowed below this point. */
  readonly budget: number;
  /** Values of the enclosing rule's parameters. */
  readonly env: Env;
}

const EMPTY: Tokens = [];
const NO_ENV: Env = new Map();

function anchored(regex: RegExp): RegExp {
  return new RegExp(`^(?:${regex.source})$`, regex.flags.replaceAll(/[gy]/g, ''));
}

function evaluate(condition: GrammarAST.Condition, env: Env): boolean {
  switch (condition.$type) {
    case 'BooleanLiteral':
      return condition.true;
    case 'ParameterReference':
      return env.get(condition.parameter.ref?.name ?? condition.parameter.$refText) ?? false;
    case 'Negation':
      return !evaluate(condition.value, env);
    case 'Conjunction':
      return evaluate(condition.left, env) && evaluate(condition.right, env);
    case 'Disjunction':
      return evaluate(condition.left, env) || evaluate(condition.right, env);
  }
}

/** Samples of a comment terminal, ended by `lineEnd` so that a line comment cannot swallow the next token. */
function commentSamples(rule: GrammarAST.TerminalRule, lineEnd: string): fc.Arbitrary<string> {
  const { regex } = generable(GrammarUtils.terminalRegex(rule));
  return fc.stringMatching(anchored(regex), { maxLength: 24 }).map((comment) => (comment.endsWith('\n') ? comment : comment + lineEnd));
}

function envKey(env: Env): string {
  return [...env]
    .filter(([, on]) => on)
    .map(([name]) => name)
    .toSorted((a, b) => a.localeCompare(b))
    .join(',');
}

function flat(parts: readonly Tokens[]): Tokens {
  return parts.flat();
}

class Builder {
  private readonly rules = new Map<string, TokensArb | undefined>();
  private readonly maxRepeat: number;
  private readonly depthSize: fc.DepthSize;
  private readonly checkTokens: boolean;
  private readonly names: fc.Arbitrary<string> | undefined;
  readonly heights: Heights;
  readonly depthIdentifier = fc.createDepthIdentifier();
  readonly separator: fc.Arbitrary<string>;
  /** Whitespace runs the lexer hides, in order of preference. */
  private readonly plain: readonly string[];
  readonly terminalValues = new Map<string, fc.Arbitrary<string>>();
  readonly warnings: string[] = [];

  readonly grammar: Grammar;
  readonly lexer: Lexer;
  readonly options: GrammarArbitraryOptions;

  constructor(grammar: Grammar, lexer: Lexer, options: GrammarArbitraryOptions) {
    this.grammar = grammar;
    this.lexer = lexer;
    this.options = options;
    this.heights = new Heights(grammar.rules.filter(isExpandable));
    this.maxRepeat = options.maxRepeat ?? 3;
    this.depthSize = options.depthSize ?? 'medium';
    this.checkTokens = options.checkTokens ?? true;
    this.plain = [' ', '\n', '\t', '\r\n', '  '].filter((text) => lexesAsHidden(lexer, text));
    this.separator = this.makeSeparator(options.layout ?? 'space');
    this.names = options.names === undefined ? undefined : fc.constantFrom(...options.names);
  }

  entry(): { rule: ExpandableRule; arbitrary: TokensArb } {
    const { entry } = this.options;
    const rule =
      entry === undefined ? GrammarUtils.getEntryRule(this.grammar) : this.grammar.rules.find((r): r is ExpandableRule => isExpandable(r) && r.name === entry);
    if (rule === undefined) throw new Error(`langium-fuzz: no parser rule ${entry ?? '(entry)'} in ${this.grammar.name ?? 'grammar'}`);
    const height = this.heights.rule(rule);
    if (!Number.isFinite(height)) throw new Error(`langium-fuzz: rule ${rule.name} cannot derive a finite document`);
    const maxDepth = this.options.maxDepth ?? height + 10;
    if (maxDepth < height) throw new Error(`langium-fuzz: rule ${rule.name} needs maxDepth >= ${String(height)}, got ${String(maxDepth)}`);
    const arbitrary = this.rule(rule, maxDepth, NO_ENV);
    if (arbitrary === undefined)
      throw new Error(`langium-fuzz: rule ${rule.name} has no derivation within maxDepth ${String(maxDepth)} under its guard conditions`);
    return { rule, arbitrary };
  }

  terminal(rule: GrammarAST.TerminalRule): fc.Arbitrary<string> {
    const known = this.terminalValues.get(rule.name);
    if (known !== undefined) return known;
    const override = this.options.terminals?.[rule.name];
    const { regex, exact } = generable(GrammarUtils.terminalRegex(rule));
    const base = override ?? fc.stringMatching(anchored(regex));
    const values = this.checked(base, rule.name, exact || override !== undefined, (text) => lexesAs(this.lexer, text, rule.name));
    this.terminalValues.set(rule.name, values);
    return values;
  }

  /**
   * `base` filtered by `check` when the check can pass at all.
   *
   * A terminal with a dropped lookahead may only lex in context (`/\$\w+(?=\s*:)/` never lexes
   * alone), and a filter that never passes would hang the run: those values are left to the
   * document-level lexer check, and the decision is recorded in {@link warnings}.
   */
  private checked(base: fc.Arbitrary<string>, name: string, standalone: boolean, check: (text: string) => boolean): fc.Arbitrary<string> {
    if (!this.checkTokens) return base;
    const passes = sampleSync(base, { count: 64, seed: 0 }).some((text) => check(text));
    if (!passes) {
      this.warnings.push(`${name}: no sampled value lexes on its own${standalone ? '' : ' (its regex has lookarounds)'}; checked in context only`);
      return base;
    }
    return base.filter((text) => check(text));
  }

  private makeSeparator(layout: Layout): fc.Arbitrary<string> {
    const hidden = (text: string): boolean => lexesAsHidden(this.lexer, text);
    const { plain } = this;
    if (layout === 'space') return fc.constant(plain[0] ?? '');
    const lineEnd = hidden('\n') ? '\n' : ' ';
    const samples = GrammarUtils.getHiddenRules(this.grammar)
      .filter((rule): rule is GrammarAST.TerminalRule => GrammarAST.isTerminalRule(rule) && GrammarUtils.isCommentTerminal(rule))
      .map((rule) => this.checked(commentSamples(rule, lineEnd), rule.name, true, hidden));
    const whitespace = plain.length > 0 ? [fc.constantFrom(...plain)] : [];
    const options = [...whitespace, ...samples];
    if (options.length === 0) return fc.constant('');
    return fc.array(fc.oneof({ withCrossShrink: true }, ...options), { minLength: whitespace.length > 0 ? 1 : 0, maxLength: 3 }).map((parts) => parts.join(''));
  }

  /**
   * The document printed from `tokens` and `trail`, with each layout that breaks the tokens
   * around it (a pair, or the last token and the trail) replaced by a plain separator that keeps
   * them.
   *
   * A layout breaks a pair when the lexer no longer reads the two tokens back: a terminal ending
   * in `(?=[ \t]*:)` stops lexing once a newline or comment comes before the `:`, and a comment
   * printed right after a token whose terminal accepts the comment's first character joins that
   * token. The document-level filter would drop such documents, most of them under the noisy
   * layout on some grammars. Other layouts stay as generated, and a document whose layout no plain
   * separator fixes is left to that filter.
   *
   * Each pair is lexed with the next token after it as right context, since a lookahead terminal
   * only lexes with what follows it (`$key` before its `:`); only the pair itself must read back.
   * The pairs are fitted from the end, so that the context's lead is the one the document gets.
   */
  fitLayout(tokens: Tokens, trail: string): GeneratedDocument {
    const fitted = [...tokens];
    for (let i = tokens.length - 1; i > 0; i -= 1) {
      const previous = tokens[i - 1];
      const token = tokens[i];
      if (previous === undefined || token === undefined) continue;
      const lead = this.fit(token.lead, previous, { after: token, next: fitted[i + 1] });
      if (lead !== token.lead) fitted[i] = { ...token, lead };
    }
    const last = tokens.at(-1);
    return toDocument(fitted, last === undefined ? trail : this.fit(trail, last));
  }

  /**
   * `layout` if the lexer reads `before`, `layout` and `after` back as the same two tokens when the
   * `next` token and its lead follow them, else a plain separator that does.
   */
  private fit(layout: string, before: LexedToken, { after, next }: { readonly after?: LexedToken; readonly next?: GeneratedToken | undefined } = {}): string {
    const expected = after === undefined ? [before] : [before, after];
    const context = next === undefined ? '' : next.lead + next.text;
    const keeps = (candidate: string): boolean => {
      const pair = before.text + candidate + (after?.text ?? '');
      return startsWithTokens(this.lexer, pair + context, pair.length, expected);
    };
    if (keeps(layout)) return layout;
    // Start the search at a position derived from the dropped layout, so that repaired
    // layouts still vary between documents.
    const start = layout.length % Math.max(1, this.plain.length);
    const candidates = [...this.plain.slice(start), ...this.plain.slice(0, start), ''];
    return candidates.find((candidate) => keeps(candidate)) ?? layout;
  }

  private token(type: string, text: fc.Arbitrary<string>): TokensArb {
    return fc.tuple(text, this.separator).map(([value, lead]): Tokens => [{ text: value, type, lead }]);
  }

  keyword(value: string): TokensArb {
    return this.token(value, fc.constant(value));
  }

  rule(rule: ExpandableRule, budget: number, env: Env): TokensArb | undefined {
    if (this.heights.rule(rule) > budget) return undefined;
    const key = `${rule.name}@${String(budget)}#${envKey(env)}`;
    if (this.rules.has(key)) return this.rules.get(key);
    const context: Context = { budget: budget - 1, env };
    const built = GrammarAST.isInfixRule(rule) ? this.infix(rule, context) : this.element(rule.definition, context);
    this.rules.set(key, built);
    return built;
  }

  private infix(rule: GrammarAST.InfixRule, context: Context): TokensArb | undefined {
    const operand = this.bare(rule.call, context);
    if (operand === undefined) return undefined;
    const operators = rule.operators.precedences.flatMap((level) => level.operators.map((op) => this.keyword(op.value)));
    const tail = this.repeat(
      fc.tuple(fc.oneof(...operators), operand).map(([op, right]) => [...op, ...right]),
      0,
    );
    return fc.tuple(operand, tail).map(([head, rest]) => [...head, ...rest]);
  }

  /** An element with its cardinality applied; `undefined` when it cannot be derived here. */
  element(element: GrammarAST.AbstractElement, context: Context): TokensArb | undefined {
    const optional = element.cardinality === '?' || element.cardinality === '*';
    const inner = optional && this.heights.bare(element) > context.budget ? undefined : this.bare(element, context);
    switch (element.cardinality) {
      case undefined:
        return inner;
      case '?':
        return inner === undefined
          ? fc.constant(EMPTY)
          : fc.oneof({ depthSize: this.depthSize, depthIdentifier: this.depthIdentifier, withCrossShrink: true }, fc.constant(EMPTY), inner);
      case '*':
      case '+': {
        if (inner === undefined) return element.cardinality === '*' ? fc.constant(EMPTY) : undefined;
        return this.repeat(inner, element.cardinality === '+' ? 1 : 0);
      }
    }
  }

  /**
   * `minLength` to `maxRepeat` repetitions of `item`, fewer the deeper the generation is.
   *
   * `fc.array` does not shorten with depth (its `depthIdentifier` only adds to the depth), so a
   * rule that recurses through a loop would branch as much at depth 10 as at depth 1, and the
   * document grows exponentially with depth. The shortest choice goes first in a depth-biased
   * `fc.oneof`, which picks it more often the deeper it is.
   */
  private repeat(item: TokensArb, minLength: 0 | 1): TokensArb {
    const maxLength = Math.max(minLength, this.maxRepeat);
    const shortest = minLength === 0 ? fc.constant(EMPTY) : item;
    if (maxLength === minLength) return shortest;
    const longer = fc.array(item, { minLength: minLength + 1, maxLength, depthIdentifier: this.depthIdentifier }).map(flat);
    // Weighted so that near the top the shortest choice is about as likely as a length of 0 (or 1)
    // was from a plain fc.array; the depth bias then adds to its weight exponentially in depth.
    return fc.oneof(
      { depthSize: this.depthSize, depthIdentifier: this.depthIdentifier, withCrossShrink: true },
      { arbitrary: shortest, weight: 1 },
      { arbitrary: longer, weight: maxLength - minLength },
    );
  }

  private bare(element: GrammarAST.AbstractElement, context: Context): TokensArb | undefined {
    switch (element.$type) {
      case 'Keyword':
        return this.keyword((element as GrammarAST.Keyword).value);
      case 'Action':
      case 'EndOfFile':
        return fc.constant(EMPTY);
      case 'Group':
        return this.group(element as GrammarAST.Group, context);
      case 'UnorderedGroup':
        return this.unordered(element as GrammarAST.UnorderedGroup, context);
      case 'Alternatives':
        return this.alternatives(element as GrammarAST.Alternatives, context);
      case 'Assignment':
        return this.assignment(element as GrammarAST.Assignment, context);
      case 'CrossReference':
        return this.reference(element as GrammarAST.CrossReference, context);
      case 'RuleCall':
        return this.ruleCall(element as GrammarAST.RuleCall, context);
      default:
        throw new Error(`langium-fuzz: unexpected ${element.$type} in a parser rule`);
    }
  }

  private group(group: GrammarAST.Group, context: Context): TokensArb | undefined {
    if (group.guardCondition !== undefined && !evaluate(group.guardCondition, context.env)) return undefined;
    const parts = group.elements.map((child) => this.element(child, context));
    return parts.includes(undefined) ? undefined : fc.tuple(...(parts as TokensArb[])).map(flat);
  }

  private unordered(group: GrammarAST.UnorderedGroup, context: Context): TokensArb | undefined {
    const parts = group.elements.map((child) => this.element(child, context));
    if (parts.includes(undefined)) return undefined;
    const indices = parts.map((_, i) => i);
    return fc
      .tuple(fc.tuple(...(parts as TokensArb[])), fc.shuffledSubarray(indices, { minLength: indices.length, maxLength: indices.length }))
      .map(([values, order]) => order.flatMap((i) => values[i] ?? EMPTY));
  }

  private alternatives(alternatives: GrammarAST.Alternatives, context: Context): TokensArb | undefined {
    const available = alternatives.elements
      .map((child) => ({ height: this.heights.element(child), arbitrary: this.element(child, context) }))
      .filter((choice): choice is { height: number; arbitrary: TokensArb } => choice.arbitrary !== undefined)
      .toSorted((a, b) => a.height - b.height)
      .map((choice) => choice.arbitrary);
    return available.length <= 1
      ? available[0]
      : fc.oneof({ depthSize: this.depthSize, depthIdentifier: this.depthIdentifier, withCrossShrink: true }, ...available);
  }

  private assignment(assignment: GrammarAST.Assignment, context: Context): TokensArb | undefined {
    if (assignment.feature === 'name') {
      const pooled = this.pooled(assignment.terminal);
      if (pooled !== undefined) return pooled;
    }
    return this.element(assignment.terminal, context);
  }

  private reference(reference: GrammarAST.CrossReference, context: Context): TokensArb | undefined {
    const terminal = GrammarUtils.getCrossReferenceTerminal(reference);
    if (terminal === undefined) throw new Error('langium-fuzz: cross-reference without a terminal');
    return this.pooled(terminal) ?? this.element(terminal, context);
  }

  /** The name pool as tokens, when `element` is a plain call of a terminal rule. */
  private pooled(element: GrammarAST.AbstractElement): TokensArb | undefined {
    if (this.names === undefined || element.cardinality !== undefined || !GrammarAST.isRuleCall(element)) return undefined;
    const target = element.rule.ref;
    if (!GrammarAST.isTerminalRule(target)) return undefined;
    const invalid = this.options.names?.filter((name) => !lexesAs(this.lexer, name, target.name)) ?? [];
    if (invalid.length > 0) throw new Error(`langium-fuzz: names ${invalid.join(', ')} do not lex as ${target.name}`);
    return this.token(target.name, this.names);
  }

  private ruleCall(call: GrammarAST.RuleCall, context: Context): TokensArb | undefined {
    const target = call.rule.ref;
    if (GrammarAST.isTerminalRule(target)) return this.token(target.name, this.terminal(target));
    if (!isExpandable(target)) throw new Error(`langium-fuzz: unresolved rule ${call.rule.$refText}`);
    const env = new Map<string, boolean>();
    for (const [i, argument] of call.arguments.entries()) {
      const parameter = argument.calledByName ? argument.parameter?.ref : target.parameters[i];
      if (parameter !== undefined) env.set(parameter.name, evaluate(argument.value, context.env));
    }
    return this.rule(target, context.budget, env);
  }
}

/** Every keyword of the grammar's parser rules (terminal rules' literals excluded). */
export function grammarKeywords(grammar: Grammar): readonly string[] {
  const values = AstUtils.streamAllContents(grammar)
    .filter(GrammarAST.isKeyword)
    .filter((keyword) => AstUtils.getContainerOfType(keyword, GrammarAST.isTerminalRule) === undefined)
    .map((keyword) => keyword.value);
  return [...new Set(values)].toSorted((a, b) => a.localeCompare(b));
}

function toDocument(tokens: Tokens, trail: string): GeneratedDocument {
  return { text: tokens.map((token) => token.lead + token.text).join('') + trail, tokens };
}

type LanguageServices = { readonly Grammar: Grammar; readonly parser: { readonly Lexer: Lexer } };

/** The builder, with every terminal's values prepared, and its documents before the lexer read-back filter. */
function unfiltered(services: LanguageServices, options: GrammarArbitraryOptions): { builder: Builder; documents: fc.Arbitrary<GeneratedDocument> } {
  const builder = new Builder(services.Grammar, services.parser.Lexer, options);
  const { arbitrary } = builder.entry();
  for (const rule of services.Grammar.rules) {
    if (GrammarAST.isTerminalRule(rule) && !rule.hidden && !rule.fragment) builder.terminal(rule);
  }
  return { builder, documents: fc.tuple(arbitrary, builder.separator).map(([tokens, trail]) => builder.fitLayout(tokens, trail)) };
}

/**
 * Derive fast-check arbitraries from a Langium grammar.
 *
 * Every document is a derivation of the entry rule, printed token by token with separators the
 * lexer hides. Pass the language's own services so that terminal values and layouts are checked
 * against its real lexer.
 */
export function grammarArbitrary(services: LanguageServices, options: GrammarArbitraryOptions = {}): GrammarArbitrary {
  const { builder, documents } = unfiltered(services, options);
  const lexer = services.parser.Lexer;
  let document = documents;
  if (options.checkTokens !== false) {
    const probe = sampleSync(documents, { count: 32, seed: 0 });
    if (probe.every((doc) => !lexesBack(lexer, doc))) {
      throw new Error(
        `langium-fuzz: none of 32 sampled documents lexes back as generated (a custom TokenBuilder, or tokens that merge without a separator?), e.g. ${JSON.stringify(probe[0]?.text.slice(0, 200))}. See inspectGrammarArbitrary.`,
      );
    }
    document = documents.filter((doc) => lexesBack(lexer, doc));
  }
  return {
    document,
    text: document.map((doc) => doc.text),
    vocabulary: { keywords: grammarKeywords(services.Grammar), terminals: builder.terminalValues, separator: builder.separator },
    warnings: builder.warnings,
  };
}

function lexesBack(lexer: Lexer, doc: GeneratedDocument): boolean {
  const lexed = lex(lexer, doc.text);
  return lexed !== undefined && sameTokens(lexed, doc.tokens);
}

/**
 * Sample the generator without its document-level lexer filter and count what that filter would
 * drop. The per-terminal filters stay on (unless `checkTokens` is false), so the count covers
 * only documents the generator really produces.
 */
export function inspectGrammarArbitrary(services: LanguageServices, options: GrammarArbitraryOptions = {}, samples = 300): GrammarInspection {
  const { builder, documents } = unfiltered(services, options);
  const rejected = sampleSync(documents, { count: samples, seed: 0 }).filter((doc) => !lexesBack(services.parser.Lexer, doc));
  return { samples, rejected: rejected.length, examples: rejected.slice(0, 5).map((doc) => doc.text), warnings: builder.warnings };
}
