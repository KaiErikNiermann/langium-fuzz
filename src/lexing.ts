import type { Lexer } from 'langium';

/** One non-hidden token as the language's own lexer reads it. */
export interface LexedToken {
  readonly text: string;
  readonly type: string;
}

/** The non-hidden tokens of `text`, or `undefined` when the lexer reports an error. */
export function lex(lexer: Lexer, text: string): readonly LexedToken[] | undefined {
  const result = lexer.tokenize(text);
  return result.errors.length > 0 ? undefined : result.tokens.map((token) => ({ text: token.image, type: token.tokenType.name }));
}

/** Whether `text` lexes to exactly one token of type `type` and nothing else. */
export function lexesAs(lexer: Lexer, text: string, type: string): boolean {
  const tokens = lex(lexer, text);
  return tokens?.length === 1 && tokens[0]?.type === type && tokens[0].text === text;
}

/** Whether `text` lexes to hidden tokens only (whitespace, comments) without errors. */
export function lexesAsHidden(lexer: Lexer, text: string): boolean {
  return lex(lexer, text)?.length === 0;
}

/**
 * `tokens` with the tokens whose type is in `layout` treated as layout: dropped at the start and
 * the end, each run of them read as one, and compared by type only (`\r\n` and `\n` alike).
 */
export function withoutLayout(tokens: readonly LexedToken[], layout: ReadonlySet<string>): LexedToken[] {
  const kept: LexedToken[] = [];
  for (const token of tokens) {
    if (!layout.has(token.type)) kept.push(token);
    else if (kept.length > 0 && kept.at(-1)?.type !== token.type) kept.push({ text: '', type: token.type });
  }
  while (kept.length > 0 && layout.has(kept.at(-1)?.type ?? '')) kept.pop();
  return kept;
}

export function sameTokens(a: readonly LexedToken[], b: readonly LexedToken[]): boolean {
  return a.length === b.length && a.every((token, i) => token.type === b[i]?.type && token.text === b[i].text);
}

/**
 * Whether the tokens of `text` that start before offset `end` are exactly `expected`, none of them
 * runs past `end`, and the lexer reports no error before it.
 *
 * What follows `end` is context, there for terminals that look ahead past their own text; how it
 * lexes is not checked.
 */
export function startsWithTokens(lexer: Lexer, text: string, end: number, expected: readonly LexedToken[]): boolean {
  const result = lexer.tokenize(text);
  if (result.errors.some((error) => error.offset < end)) return false;
  const tokens = result.tokens.filter((token) => token.startOffset < end);
  const contained = tokens.every((token) => (token.endOffset ?? token.startOffset) < end);
  return (
    contained &&
    sameTokens(
      tokens.map((token) => ({ text: token.image, type: token.tokenType.name })),
      expected,
    )
  );
}
