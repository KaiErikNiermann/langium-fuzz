import type { Lexer } from 'langium';
import { lex } from '../src/lexing.ts';

export function bad(lexer: Lexer, text: string): number {
  // ruleid: langium-fuzz-tokenize-outside-lexing
  return lexer.tokenize(text).tokens.length;
}

export function good(lexer: Lexer, text: string): number | undefined {
  // ok: langium-fuzz-tokenize-outside-lexing
  return lex(lexer, text)?.length;
}
