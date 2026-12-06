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

/** A newline that is a token, not hidden: it ends a statement, as in shell-like languages. */
export const LINES = String.raw`grammar Lines
entry Program: (stmts+=Stmt | NL)*;
Stmt: 'say' name=ID;
terminal NL: /\r?\n/;
terminal ID: /[a-z]+/;
hidden terminal WS: /[ \t]+/;
hidden terminal SL_COMMENT: /#[^\n\r]*/;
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

/**
 * Lookahead terminals after a keyword that a comment would join: the layout before each `$key`
 * can only be checked with the `:` after it (drawn by the grammar generator in test/meta).
 */
export const LOOKAHEAD_AFTER = String.raw`grammar LookaheadAfter
entry Model: (items+=Item)*;
Item: 'is' first=KEY ':' second=KEY ':' name=WORD;
hidden terminal WS: /\s+/;
hidden terminal COMMENT: /%[^\n\r]*/;
terminal KEY: /\$[a-z]+(?=[ \t]*:)/;
terminal WORD: /[a-z][a-z%]*/;
`;

/**
 * Recursion through nested `*` loops (`R1` calls `R1` inside two of them), drawn by the grammar
 * generator in test/meta. Before repetitions were depth-biased, its tenth document exhausted a
 * 1.5 GB heap.
 */
export const EXPLOSIVE = String.raw`grammar Generated
entry Model: ('k0' name=ID)? ('k1' ('k2' (('k3' f0=R0) & ('k4' '[' f1=R0) & ('k5' )) | '='  | '<' ('>' f2=ID | '|' )?))? ('k10' f3=[R1:ID] | '?' f4?='}' ('-' )* ('k13' 'is')*) (('!@' ('k15' f5=[R1:ID] (('k16' f6=R0 f7=ID ':') & ('!*' )) ('!+' (('!=' ':') & ('!<' 'to')) | '!>' ('!|' '.' f8=[R1:ID] (('k23' (('k24' '.' '[') & ('!-' f9+=R1<true, false> ':') & ('k26' ))) & ('@@' ';') & ('k28' f10=[R1:ID])) | 'k29' f11=[R0:ID] | 'k30' ) ('k31' )* f12=R0))?) & ('k32' ('k33' ';' f13+=R0 | '@>' ) ('k35' f14=[R1:ID] ('@~' ':' f15+=R0 ':' | '@?' ':' | '@-' '[')? ('k39' '}' f16+=ID ')' | 'k40' ']' ('k41' f17=R0 f18+=HEX | 'k42'  | 'k43' (('k44' ) & ('k45' f19=[R1:ID] (('k46' f20+=ID f21+=HEX ',') & ('^>' f22=R0 (('^|' f23?=';') & ('^~' '[' '[' (('^?' ) & ('^-' ';') & ('k52' f24=R1<false, false> '(')))))) f25+=HEX) & ('k53' f26=[R0:ID] ':')) ';' '[') | '&^' ('&&'  | 'k56' f27=R0 | '&+' )? ('&=' f28?=';' ':' f29+=R0 | '&<' ('&>' ',')* ']'))? | '&|' ) ('&~' ',' '}')*));
R0: 'r0' name=ID ('&?' ('&-' ':' ('*!' 'to' ':' ':' | 'k66' f0=R0 | 'k67' )? ',' | 'k68' ('k69'  | '*+' f1+=R1<true, true>) | '*=' ('k72' ':' f2?=':')?) | 'k73'  | '*|' ) f3?='{' f4+=HEX;
R1<P0, P1>: 'r1' name=ID ':' ':' (('k75' ('k76' ('k77'  | <!P0> 'k78' '}' f0=[R0:ID]) ')' ('k79' (('k80' f1?=';' f2=R1<true, false> f3=[R0:ID]) & ('k81' (('k82' f4=[R1:ID] ':' '.') & ('k83' ':' '(' 'to') & ('k84' ':' ']')) ('k85' ':' ':' | <!P0> 'k86' '{' f5=R0 | <!P0> 'k87' f6?=',' '[')? f7=R1<false, false>)))*)* '}') & ('+~' ) & ('k89' )) (('+-' (('=!' ) & ('=@' f8?='{' (('k93' ) & ('k94' 'is' (('k95' 'is' ('k96' '(' ('k97' ':')+ f9?='[' | <P0> 'k98'  | <!P0> 'k99' ('=|'  | <!P0> 'k101' f10+=R1<false, false> '('))?) & ('k102' ':' f11=[R0:ID] f12=[R0:ID]) & ('k103' ('k104'  | <!P1> 'k105'  | <!P1> 'k106' )? ')')) ('<&' )?)) ']') & ('<*' )) '}') & ('k109' ));
hidden terminal WS: /[ \t]+/;
hidden terminal NL: /\r?\n/;
terminal ID: /[_a-zA-Z][\w_]*/;
terminal HEX: /#[0-9a-f]{3}(?![0-9a-z])/;
hidden terminal PCT_COMMENT: /%[^\n\r]*/;
`;
