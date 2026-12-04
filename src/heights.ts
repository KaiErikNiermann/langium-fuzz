import { GrammarAST } from 'langium';

/** A parser rule the generator can expand: an ordinary rule or a Langium 4 infix rule. */
export type ExpandableRule = GrammarAST.ParserRule | GrammarAST.InfixRule;

export function isExpandable(rule: GrammarAST.AbstractRule | undefined): rule is ExpandableRule {
  return GrammarAST.isParserRule(rule) || GrammarAST.isInfixRule(rule);
}

/**
 * Minimal derivation heights.
 *
 * The height of a rule is the smallest number of nested rule expansions needed to derive a
 * terminal string from it: $h(r) = 1 + h(\mathrm{def}(r))$, where a group takes the max of its
 * children, an alternative the min, and `?`/`*` cardinalities and tokens contribute $0$. Computed
 * as a least fixed point, so a rule that can never terminate keeps height $\infty$.
 */
export class Heights {
  private readonly ruleHeights = new Map<ExpandableRule, number>();

  constructor(rules: readonly ExpandableRule[]) {
    for (const rule of rules) this.ruleHeights.set(rule, Infinity);
    let changed = true;
    while (changed) {
      changed = false;
      for (const rule of rules) {
        const next = 1 + this.bodyHeight(rule);
        if (next >= this.rule(rule)) {
          continue;
        }

        this.ruleHeights.set(rule, next);
        changed = true;
      }
    }
  }

  /** Height of a rule; $\infty$ for a rule that cannot derive a finite string. */
  rule(rule: ExpandableRule): number {
    return this.ruleHeights.get(rule) ?? Infinity;
  }

  bodyHeight(rule: ExpandableRule): number {
    return GrammarAST.isInfixRule(rule) ? this.ruleCallHeight(rule.call) : this.element(rule.definition);
  }

  /** Height of an element, its cardinality included. */
  element(element: GrammarAST.AbstractElement): number {
    return element.cardinality === '?' || element.cardinality === '*' ? 0 : this.bare(element);
  }

  /** Height of an element ignoring its cardinality. */
  bare(element: GrammarAST.AbstractElement): number {
    switch (element.$type) {
      case 'Group':
      case 'UnorderedGroup': {
        const { elements } = element as GrammarAST.Group | GrammarAST.UnorderedGroup;
        return Math.max(0, ...elements.map((child) => this.element(child)));
      }
      case 'Alternatives': {
        const { elements } = element as GrammarAST.Alternatives;
        return Math.min(...elements.map((child) => this.element(child)));
      }
      case 'Assignment':
        return this.element((element as GrammarAST.Assignment).terminal);
      case 'RuleCall':
        return this.ruleCallHeight(element as GrammarAST.RuleCall);
      default:
        // Keywords, cross-references, actions and EOF never expand a parser rule.
        return 0;
    }
  }

  private ruleCallHeight(call: GrammarAST.RuleCall): number {
    const target = call.rule.ref;
    return isExpandable(target) ? this.rule(target) : 0;
  }
}
