import { RegExpParser, visitRegExpAST } from '@eslint-community/regexpp';

/** A regular expression fast-check can generate from, and whether it is the original one. */
export interface GenerableRegex {
  readonly regex: RegExp;
  /** False when assertions were dropped, so the values over-approximate the original language. */
  readonly exact: boolean;
}

/**
 * Drop the assertions `fc.stringMatching` cannot generate from (lookahead, lookbehind, `\b`, `\B`).
 *
 * Langium terminals often end in a lookahead (`/#[0-9a-f]{6}(?![\w-])/`) that constrains what may
 * follow the token, not the token itself. Dropping it gives a superset of the token's values; the
 * generator then keeps only the documents the language's own lexer reads back as generated.
 */
export function generable(regex: RegExp): GenerableRegex {
  const pattern = new RegExpParser().parsePattern(regex.source, 0, regex.source.length, {
    unicode: regex.unicode,
    unicodeSets: regex.unicodeSets,
  });
  const spans: [number, number][] = [];
  visitRegExpAST(pattern, {
    onAssertionEnter(node) {
      if (node.kind === 'lookahead' || node.kind === 'lookbehind' || node.kind === 'word') spans.push([node.start, node.end]);
    },
  });
  if (spans.length === 0) return { regex, exact: true };
  let source = '';
  let cursor = 0;
  const ordered = spans.toSorted((a, b) => a[0] - b[0]);
  for (const [start, end] of ordered) {
    // A nested assertion lies inside one already dropped.
    if (start < cursor) continue;
    source += regex.source.slice(cursor, start);
    cursor = end;
  }
  source += regex.source.slice(cursor);
  return { regex: new RegExp(source, regex.flags), exact: false };
}
