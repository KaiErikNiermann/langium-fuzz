import * as fc from 'fast-check';
import type { Vocabulary } from './generate.ts';

/** One edit of a document's text. */
export type Mutation = (text: string) => string;

/** An astral-plane character, which a UTF-16 string holds as two code units. */
const GRINNING_FACE = '\u{1F600}';

/** Characters that tend to break structure, plus a few that mean nothing to most grammars. */
const STRUCTURAL = [
  ' ',
  '\t',
  '\n',
  '\r',
  '"',
  "'",
  '`',
  '\\',
  '/',
  '*',
  '#',
  '%',
  '$',
  '@',
  ':',
  ';',
  ',',
  '.',
  '=',
  '-',
  '+',
  '(',
  ')',
  '[',
  ']',
  '{',
  '}',
  '<',
  '>',
  '|',
  '&',
  '!',
  '?',
  'a',
  '0',
  'é',
  '\0',
  '�',
  GRINNING_FACE,
];

function at(offset: number, text: string): number {
  return offset % (text.length + 1);
}

/** A mutation of a span of up to 16 characters starting at a generated offset. */
function spanMutation(edit: (text: string, start: number, length: number) => string): fc.Arbitrary<Mutation> {
  return fc.tuple(fc.nat(), fc.integer({ min: 1, max: 16 })).map(
    ([offset, length]): Mutation =>
      (text) =>
        edit(text, at(offset, text), length),
  );
}

/**
 * Text-level mutations of a document: insert a structural character or a keyword, delete or
 * duplicate a span, move a line, truncate.
 */
export function mutation(vocabulary: Pick<Vocabulary, 'keywords'>): fc.Arbitrary<Mutation> {
  const insertions = [...STRUCTURAL, ...vocabulary.keywords];
  return fc.oneof(
    fc.tuple(fc.nat(), fc.constantFrom(...insertions)).map(([offset, piece]): Mutation => (text) => {
      const i = at(offset, text);
      return text.slice(0, i) + piece + text.slice(i);
    }),
    spanMutation((text, i, length) => text.slice(0, i) + text.slice(i + length)),
    spanMutation((text, i, length) => text.slice(0, i + length) + text.slice(i)),
    fc.tuple(fc.nat(), fc.nat()).map(([from, to]): Mutation => (text) => {
      const lines = text.split('\n');
      const [line = ''] = lines.splice(from % lines.length, 1);
      lines.splice(to % (lines.length + 1), 0, line);
      return lines.join('\n');
    }),
    fc.nat().map(
      (offset): Mutation =>
        (text) =>
          text.slice(0, at(offset, text)),
    ),
  );
}

/** Documents from `base` with one to four mutations applied. */
export function mutated(base: fc.Arbitrary<string>, vocabulary: Pick<Vocabulary, 'keywords'>): fc.Arbitrary<string> {
  return fc
    .tuple(base, fc.array(mutation(vocabulary), { minLength: 1, maxLength: 4 }))
    .map(([text, edits]) => edits.reduce((current, edit) => edit(current), text));
}

/** Keywords, terminal values and separators in random order, with no grammar structure. */
export function tokenSoup(vocabulary: Vocabulary): fc.Arbitrary<string> {
  const pieces: fc.Arbitrary<string>[] = [vocabulary.separator, ...vocabulary.terminals.values()];
  if (vocabulary.keywords.length > 0) pieces.push(fc.constantFrom(...vocabulary.keywords));
  return fc.array(fc.oneof(...pieces), { maxLength: 40 }).map((parts) => parts.join(' '));
}
