/**
 * Random Langium grammars that are valid and LL(1) by construction, for stress-testing the generator.
 *
 * A grammar is drawn as a small model (rules made of elements), and {@link printGrammar} turns it
 * into `.langium` text. The printer enforces what makes the grammar valid and unambiguous, so the
 * model arbitraries stay context-free and shrink freely:
 *
 * - Every `?`, `*` and `+` group, every alternative and every unordered part starts with a decision
 *   keyword used nowhere else in the grammar, so every parser decision is made on one token that
 *   only that decision can see.
 * - Every non-entry rule starts with its own head keyword. Two calls of one rule in a row then
 *   cannot pass a decision keyword from the first call to the second (`a=R b=R` with
 *   `R: ('k' x)+` would).
 * - A call outside `?` and `*` goes only to a rule declared later, so every rule derives a finite
 *   document and no rule is left-recursive; calls inside `?` and `*` may go anywhere.
 * - A call back to an earlier rule or the same rule is followed by a filler keyword. Without it a
 *   rule's trailing `?` could follow the rule itself (`R: 'r' ('c' y=R)? ('d' …)?`, the dangling
 *   else), and the grammar would not be LL(1).
 * - Every unordered group is followed by a filler keyword, so no part keyword can follow the
 *   group: Langium 4.4.2 loops past the last part when a part keyword follows the group, and
 *   rejects valid input (`R: 'r' (('a') & ('b'));` called before `'b'` rejects `r a b b`).
 * - An element that its rule kind cannot hold (an assignment in a data type rule, a call with no
 *   possible target) is printed as a plain keyword instead of being rejected.
 *
 * Terminals come from a pool chosen to collide the way real grammars do: an `INT` declared before
 * an identifier terminal that also matches digits, a lookahead terminal, a comment whose first
 * character another terminal accepts.
 */
import * as fc from 'fast-check';

export type Op = '=' | '+=';
export type Cardinality = '?' | '*' | '+';
/** How a decision keyword is spelled: `k3` or a run of symbols. */
export type Decision = 'word' | 'symbol';

export interface Guard {
  readonly parameter: number;
  readonly negated: boolean;
}

export interface Branch {
  readonly decision: Decision;
  readonly guard: Guard | undefined;
  readonly body: readonly Element[];
}

export interface Part {
  readonly decision: Decision;
  readonly body: readonly Element[];
}

export type Element =
  | { readonly kind: 'keyword'; readonly filler: number }
  | { readonly kind: 'terminal'; readonly terminal: number; readonly op: Op }
  | { readonly kind: 'keyValue' }
  | { readonly kind: 'flag'; readonly filler: number }
  | { readonly kind: 'call'; readonly target: number; readonly op: Op; readonly args: readonly boolean[] }
  | { readonly kind: 'datatype'; readonly target: number }
  | { readonly kind: 'fragment'; readonly target: number }
  | { readonly kind: 'reference'; readonly target: number }
  | { readonly kind: 'group'; readonly cardinality: Cardinality; readonly decision: Decision; readonly body: readonly Element[] }
  | { readonly kind: 'alternatives'; readonly optional: boolean; readonly branches: readonly Branch[] }
  | { readonly kind: 'unordered'; readonly parts: readonly Part[] };

export type RuleModel =
  | { readonly kind: 'parser'; readonly parameters: number; readonly body: readonly Element[] }
  | { readonly kind: 'datatype'; readonly body: readonly Element[] }
  | { readonly kind: 'fragment'; readonly body: readonly Element[] }
  | { readonly kind: 'infix'; readonly operand: number; readonly levels: readonly (readonly Decision[])[] };

export type Whitespace = 'all' | 'horizontal' | 'none';

export interface GrammarModel {
  readonly whitespace: Whitespace;
  /** Pool indices of the extra terminals, in declaration order. */
  readonly terminals: readonly number[];
  /** Where `ID` goes among them. */
  readonly idPosition: number;
  readonly entry: readonly Element[];
  readonly rules: readonly RuleModel[];
}

interface TerminalSpec {
  readonly name: string;
  readonly regex: string;
  readonly hidden?: boolean;
}

const ID: TerminalSpec = { name: 'ID', regex: String.raw`/[_a-zA-Z][\w_]*/` };

/** Terminals a grammar may add to `ID`, in any order and any subset. */
const TERMINAL_POOL: readonly TerminalSpec[] = [
  { name: 'INT', regex: '/[0-9]+/' },
  // Overlaps INT and ID: which one wins depends on the declaration order.
  { name: 'NAME', regex: "/[a-z0-9][a-z0-9']*/" },
  { name: 'STRING', regex: String.raw`/"[^"\n]*"/` },
  { name: 'HEX', regex: '/#[0-9a-f]{3}(?![0-9a-z])/' },
  // Lexes only when a `:` follows on the same line; used only as `KEY ':'`.
  { name: 'KEY', regex: String.raw`/\$[a-z]+(?=[ \t]*:)/` },
  // Accepts `%`, the first character of PCT_COMMENT.
  { name: 'WORD', regex: '/[a-z][a-z%]*/' },
  { name: 'SL_COMMENT', regex: String.raw`/\/\/[^\n\r]*/`, hidden: true },
  { name: 'ML_COMMENT', regex: String.raw`/\/\*[\s\S]*?\*\//`, hidden: true },
  { name: 'PCT_COMMENT', regex: String.raw`/%[^\n\r]*/`, hidden: true },
];

/** Keywords that may repeat anywhere except at the start of a decision. */
const FILLERS: readonly string[] = [';', ',', ':', '(', ')', '{', '}', '[', ']', '.', 'is', 'to'];
/** Characters of symbol decision keywords; disjoint from the fillers. */
const DECISION_SYMBOLS = '!@^&*+=<>|~?-';

// --- Arbitraries ---

const decision = fc.constantFrom<Decision>('word', 'symbol');
const op = fc.constantFrom<Op>('=', '+=');
const index = fc.nat({ max: 15 });
const callArgs = fc.array(fc.boolean(), { maxLength: 2 });
const guardArb: fc.Arbitrary<Guard | undefined> = fc.option(fc.record({ parameter: fc.nat({ max: 1 }), negated: fc.boolean() }), { nil: undefined });
const levelsArb = fc.array(fc.array(decision, { minLength: 1, maxLength: 2 }), { minLength: 1, maxLength: 3 });

const leaf: fc.Arbitrary<Element> = fc.oneof(
  fc.record({ kind: fc.constant('keyword' as const), filler: index }),
  fc.record({ kind: fc.constant('terminal' as const), terminal: index, op }),
  fc.record({ kind: fc.constant('keyValue' as const) }),
  fc.record({ kind: fc.constant('flag' as const), filler: index }),
  fc.record({ kind: fc.constant('call' as const), target: index, op, args: callArgs }),
  fc.record({ kind: fc.constant('datatype' as const), target: index }),
  fc.record({ kind: fc.constant('fragment' as const), target: index }),
  fc.record({ kind: fc.constant('reference' as const), target: index }),
);

const { element: elementArb } = fc.letrec<{ element: Element; body: readonly Element[] }>((tie) => {
  const body = tie('body');
  const branches = fc.array(fc.record({ decision, guard: guardArb, body }), { minLength: 2, maxLength: 3 });
  const parts = fc.array(fc.record({ decision, body }), { minLength: 2, maxLength: 3 });
  return {
    element: fc.oneof(
      // maxDepth keeps rules under Chevrotain's 255 uses of one parsing method per rule.
      { depthSize: 'small', maxDepth: 3, withCrossShrink: true },
      leaf,
      fc.record({ kind: fc.constant('group' as const), cardinality: fc.constantFrom<Cardinality>('?', '*', '+'), decision, body }),
      fc.record({
        kind: fc.constant('alternatives' as const),
        optional: fc.boolean(),
        branches,
      }),
      fc.record({ kind: fc.constant('unordered' as const), parts }),
    ),
    body: fc.array(tie('element'), { maxLength: 3 }),
  };
});

const bodyArb = fc.array(elementArb, { maxLength: 4 });

const ruleArb: fc.Arbitrary<RuleModel> = fc.oneof(
  { weight: 4, arbitrary: fc.record({ kind: fc.constant('parser' as const), parameters: fc.nat({ max: 2 }), body: bodyArb }) },
  { weight: 1, arbitrary: fc.record({ kind: fc.constant('datatype' as const), body: bodyArb }) },
  { weight: 1, arbitrary: fc.record({ kind: fc.constant('fragment' as const), body: bodyArb }) },
  {
    weight: 1,
    arbitrary: fc.record({
      kind: fc.constant('infix' as const),
      operand: index,
      levels: levelsArb,
    }),
  },
);

export const grammarModel: fc.Arbitrary<GrammarModel> = fc.record({
  whitespace: fc.oneof({ weight: 8, arbitrary: fc.constant<Whitespace>('all') }, fc.constantFrom<Whitespace>('horizontal', 'none')),
  terminals: fc.shuffledSubarray(
    TERMINAL_POOL.map((_, i) => i),
    { maxLength: 5 },
  ),
  idPosition: index,
  entry: bodyArb,
  rules: fc.array(ruleArb, { maxLength: 6 }),
});

// --- Printing ---

interface Scope {
  /** Index of the rule being printed; the entry rule is -1. */
  readonly rule: number;
  readonly kind: RuleModel['kind'] | 'entry';
  /** Inside a `?` or `*` group (or an optional alternative): calls may recurse. */
  readonly optional: boolean;
  readonly parameters: number;
}

const RULE_PREFIX: Readonly<Record<RuleModel['kind'], string>> = { parser: 'R', datatype: 'D', fragment: 'F', infix: 'I' };

/** The `n`th string over `alphabet` in bijective numbering (all strings of length 1, then 2, ...). */
function bijective(n: number, alphabet: string): string {
  let out = '';
  let rest = n + 1;
  while (rest > 0) {
    rest -= 1;
    out = (alphabet[rest % alphabet.length] ?? '') + out;
    rest = Math.floor(rest / alphabet.length);
  }
  return out;
}

class Printer {
  private decisions = 0;
  private features = 0;
  private featurePrefix = 'f';
  private readonly model: GrammarModel;
  private readonly terminals: readonly TerminalSpec[];
  private readonly valueTerminals: readonly string[];
  private readonly hasKey: boolean;

  constructor(model: GrammarModel) {
    this.model = model;
    const extra = model.terminals.map((i) => TERMINAL_POOL[i]).filter((spec): spec is TerminalSpec => spec !== undefined);
    const at = model.idPosition % (extra.length + 1);
    this.terminals = [...extra.slice(0, at), ID, ...extra.slice(at)];
    this.valueTerminals = this.terminals.filter((spec) => spec.hidden !== true && spec.name !== 'KEY').map((spec) => spec.name);
    this.hasKey = this.terminals.some((spec) => spec.name === 'KEY');
  }

  print(): string {
    const { model } = this;
    const lines = [
      'grammar Generated',
      `entry Model: {infer Model} (${this.decision('word')} name=ID)? ${this.body(model.entry, { rule: -1, kind: 'entry', optional: false, parameters: 0 })};`,
    ];
    for (const [i, rule] of model.rules.entries()) lines.push(this.rule(rule, i));
    switch (model.whitespace) {
      case 'all':
        lines.push(String.raw`hidden terminal WS: /\s+/;`);
        break;
      case 'horizontal':
        lines.push(String.raw`hidden terminal WS: /[ \t]+/;`, String.raw`hidden terminal NL: /\r?\n/;`);
        break;
      case 'none':
        break;
    }
    for (const spec of this.terminals) lines.push(`${spec.hidden === true ? 'hidden ' : ''}terminal ${spec.name}: ${spec.regex};`);
    return lines.join('\n') + '\n';
  }

  private ruleName(i: number): string {
    const rule = this.model.rules[i];
    return rule === undefined ? 'Model' : `${RULE_PREFIX[rule.kind]}${String(i)}`;
  }

  private rule(rule: RuleModel, i: number): string {
    this.features = 0;
    this.featurePrefix = rule.kind === 'fragment' ? `g${String(i)}_` : 'f';
    const head = `'r${String(i)}'`;
    const scope = (kind: RuleModel['kind'], parameters = 0): Scope => ({ rule: i, kind, optional: false, parameters });
    switch (rule.kind) {
      case 'parser': {
        const parameters = Array.from({ length: rule.parameters }, (_, p) => `P${String(p)}`);
        const signature = parameters.length > 0 ? `<${parameters.join(', ')}>` : '';
        return `R${String(i)}${signature}: ${head} name=ID ${this.body(rule.body, scope('parser', rule.parameters))};`;
      }
      case 'datatype':
        return `D${String(i)} returns string: ${head} ${this.body(rule.body, scope('datatype'))};`;
      case 'fragment':
        return `fragment F${String(i)}: g${String(i)}_head?=${head} ${this.body(rule.body, scope('fragment'))};`;
      case 'infix': {
        const operand = this.pick(i, false, (r) => r.kind === 'parser' && r.parameters === 0, rule.operand);
        // No parser rule to operate on: a plain rule under the same name, so calls still resolve.
        if (operand === undefined) return `I${String(i)}: ${head} name=ID;`;
        const levels = rule.levels.map((level) => level.map((d) => this.decision(d)).join(' | '));
        return `infix I${String(i)} on ${this.ruleName(operand)}: ${levels.join(' > ')};`;
      }
    }
  }

  private body(elements: readonly Element[], scope: Scope): string {
    return elements.map((element) => this.element(element, scope)).join(' ');
  }

  private feature(): string {
    const name = `${this.featurePrefix}${String(this.features)}`;
    this.features += 1;
    return name;
  }

  private decision(kind: Decision): string {
    const n = this.decisions;
    this.decisions += 1;
    return kind === 'word' ? `'k${String(n)}'` : `'${bijective(n, DECISION_SYMBOLS)}'`;
  }

  private filler(n: number): string {
    return `'${FILLERS[n % FILLERS.length] ?? ';'}'`;
  }

  /**
   * The `choice`th rule matching `accept` that a call from `scope` may target: any rule from inside
   * `?` or `*`, else only a rule declared later.
   */
  private pick(from: number, anywhere: boolean, accept: (rule: RuleModel) => boolean, choice: number): number | undefined {
    const candidates = this.model.rules.map((rule, i) => (accept(rule) && (anywhere || i > from) ? i : -1)).filter((i) => i >= 0);
    return candidates.length === 0 ? undefined : candidates[choice % candidates.length];
  }

  private element(element: Element, scope: Scope): string {
    const datatype = scope.kind === 'datatype';
    switch (element.kind) {
      case 'keyword':
        return this.filler(element.filler);
      case 'terminal': {
        const name = this.valueTerminals[element.terminal % this.valueTerminals.length] ?? 'ID';
        return datatype ? name : `${this.feature()}${element.op}${name}`;
      }
      case 'keyValue':
        if (!this.hasKey) return this.filler(2);
        return datatype ? `KEY ':'` : `${this.feature()}=KEY ':'`;
      case 'flag':
        return datatype ? this.filler(element.filler) : `${this.feature()}?=${this.filler(element.filler)}`;
      case 'call':
        return datatype ? this.datatypeCall(element.target, scope) : this.call(element, scope);
      case 'datatype':
        return this.datatypeCall(element.target, scope);
      case 'fragment':
      case 'reference':
        return this.inlineCall(element, scope);
      case 'group': {
        const inner: Scope = { ...scope, optional: scope.optional || element.cardinality !== '+' };
        return `(${this.decision(element.decision)} ${this.body(element.body, inner)})${element.cardinality}`;
      }
      case 'alternatives':
        return this.alternatives(element, scope);
      case 'unordered': {
        // The closing filler keeps every part keyword out of what follows the group (see the
        // module comment).
        const parts = element.parts.map((part) => `(${this.decision(part.decision)} ${this.body(part.body, scope)})`);
        return `(${parts.join(' & ')}) ${this.filler(0)}`;
      }
    }
  }

  private alternatives(element: Extract<Element, { kind: 'alternatives' }>, scope: Scope): string {
    const inner: Scope = { ...scope, optional: scope.optional || element.optional };
    const branches = element.branches.map((branch, b) => {
      const guard = b > 0 && branch.guard !== undefined && scope.parameters > 0 ? this.guard(branch.guard, scope.parameters) : '';
      return `${guard}${this.decision(branch.decision)} ${this.body(branch.body, inner)}`;
    });
    return `(${branches.join(' | ')})${element.optional ? '?' : ''}`;
  }

  /** A fragment call or a cross-reference: neither may appear in a data type rule. */
  private inlineCall(element: Extract<Element, { kind: 'fragment' | 'reference' }>, scope: Scope): string {
    if (scope.kind === 'datatype') return this.filler(element.target);
    const fragment = element.kind === 'fragment';
    const target = fragment
      ? this.pick(scope.rule, false, (r) => r.kind === 'fragment', element.target)
      : this.pick(-1, true, (r) => r.kind === 'parser', element.target);
    if (target === undefined) return this.filler(element.target);
    return fragment ? this.ruleName(target) : `${this.feature()}=[${this.ruleName(target)}:ID]`;
  }

  private guard(guard: Guard, parameters: number): string {
    return `<${guard.negated ? '!' : ''}P${String(guard.parameter % parameters)}> `;
  }

  private call(element: Extract<Element, { kind: 'call' }>, scope: Scope): string {
    const target = this.pick(scope.rule, scope.optional, (r) => r.kind === 'parser' || r.kind === 'infix', element.target);
    if (target === undefined) return this.filler(element.target);
    const rule = this.model.rules[target];
    const parameters = rule?.kind === 'parser' ? rule.parameters : 0;
    const args = Array.from({ length: parameters }, (_, p) => String(element.args[p] ?? false));
    const argList = args.length > 0 ? `<${args.join(', ')}>` : '';
    const call = `${this.feature()}${element.op}${this.ruleName(target)}${argList}`;
    return target <= scope.rule ? `${call} ${this.filler(1)}` : call;
  }

  private datatypeCall(choice: number, scope: Scope): string {
    const target = this.pick(scope.rule, false, (r) => r.kind === 'datatype', choice);
    if (target === undefined) return this.filler(choice);
    return scope.kind === 'datatype' ? this.ruleName(target) : `${this.feature()}=${this.ruleName(target)}`;
  }
}

/** The `.langium` text of a grammar model. */
export function printGrammar(model: GrammarModel): string {
  return new Printer(model).print();
}
