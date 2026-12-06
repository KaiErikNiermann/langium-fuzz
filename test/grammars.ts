import type { LangiumServices } from 'langium/lsp';
import { createServicesForGrammar } from 'langium/grammar';

const COMMON_TERMINALS = String.raw`
hidden terminal WS: /\s+/;
terminal ID: /[_a-zA-Z][\w_]*/;
terminal INT returns number: /[0-9]+/;
hidden terminal ML_COMMENT: /\/\*[\s\S]*?\*\//;
hidden terminal SL_COMMENT: /\/\/[^\n\r]*/;
`;

/** Declarations, cross-references, a Langium 4 infix rule and nested parentheses. */
export const ITEMS = `grammar Items
entry Model: (items+=Item)*;
Item: 'item' name=ID ('extends' parent=[Item:ID])? '{' (values+=Expr)* '}';
infix Bin on Prim: '*' | '/' > '+' | '-';
Prim: value=INT | '(' inner=Bin ')';
Expr: Bin ';';
${COMMON_TERMINALS}`;

/** Rule parameters and guarded alternatives: `break` is only allowed inside a loop. */
export const GUARDS = `grammar Guards
entry Model: (stmts+=Stmt<false>)*;
Stmt<InLoop>: 'let' name=ID '=' value=Expr ';' | <InLoop> 'break' ';' | 'loop' '{' (body+=Stmt<true>)* '}';
Expr: Primary ({infer Plus.left=current} '+' right=Primary)*;
Primary: value=INT | '(' Expr ')';
${COMMON_TERMINALS}`;

/** Unordered groups, a fragment, a data type rule and a boolean assignment. */
export const UNORDERED = `grammar Unordered
entry Model: (decls+=Decl)*;
Decl: 'decl' name=QName (('public' public?='!') & ('size' size=INT)) Body;
fragment Body: '{' (tags+=QName (',' tags+=QName)*)? '}';
QName returns string: ID ('.' ID)*;
${COMMON_TERMINALS}`;

/** No hidden terminals at all: tokens must be printed back to back. */
export const DENSE = `grammar Dense
entry Model: (parts+=Part)*;
Part: word=WORD | number=NUM | '[' (parts+=Part)* ']';
terminal WORD: /[a-z]+/;
terminal NUM: /[0-9]+/;
`;

export const GRAMMARS = { ITEMS, GUARDS, UNORDERED, DENSE } as const;

const cache = new Map<string, Promise<LangiumServices>>();

export function services(grammar: string): Promise<LangiumServices> {
  let pending = cache.get(grammar);
  if (pending === undefined) {
    pending = createServicesForGrammar({ grammar });
    cache.set(grammar, pending);
  }
  return pending;
}

/**
 * Terminals with lookarounds, one of which (`KEY`) only lexes when a `:` follows on the same line,
 * and a line comment that breaks that lookahead when printed before the `:`.
 */
export const LOOKAROUND = String.raw`grammar Lookaround
entry Model: (entries+=Entry)*;
Entry: key=KEY ':' value=(HEX | WORD) ';';
hidden terminal WS: /\s+/;
hidden terminal SL_COMMENT: /\/\/[^\n\r]*/;
terminal KEY: /\$[a-z]+(?=[ \t]*:)/;
terminal HEX: /#[0-9a-f]{3}(?![0-9a-z])/;
terminal WORD: /\b[a-z]+\b/;
`;

/** Two adjacent identifiers with nothing to separate them: no document lexes back. */
export const MERGING = `grammar Merging
entry Model: first=WORD second=WORD;
terminal WORD: /[a-z]+/;
`;

/** `INT` comes first, so an `ID` value starting with a digit lexes as `INT` plus more (as in vscode-ott). */
export const SHADOWED = String.raw`grammar Shadowed
entry Model: (names+=ID | numbers+=INT)*;
hidden terminal WS: /\s+/;
terminal INT: /[0-9]+/;
terminal ID: /[a-z0-9][a-z0-9]*/;
`;

/** A comment character that a terminal also accepts: a comment printed right after a token joins it (as in vscode-ott). */
export const ABSORBING = String.raw`grammar Absorbing
entry Model: (items+=Item)*;
Item: 'item' name=WORD;
hidden terminal WS: /\s+/;
hidden terminal COMMENT: /%[^\n\r]*/;
terminal WORD: /[a-z][a-z%]*/;
`;
