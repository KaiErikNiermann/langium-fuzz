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

export function sameTokens(a: readonly LexedToken[], b: readonly LexedToken[]): boolean {
  return a.length === b.length && a.every((token, i) => token.type === b[i]?.type && token.text === b[i].text);
}
