/**
 * The site's search index, as the palette receives it from /search.json:
 * one entry per page, heading and API symbol.
 */

export const ENTRY_KINDS = [
  'page',
  'heading',
  'function',
  'const',
  'class',
  'interface',
  'type',
  'member',
] as const;

export type EntryKind = (typeof ENTRY_KINDS)[number];

export interface SearchEntry {
  /** Unique across the index. */
  readonly id: string;
  readonly title: string;
  readonly kind: EntryKind;
  /** Where it lives, shown beside the title: a page title or an import path. */
  readonly context: string;
  /** Route without the base path, with a #fragment for headings. */
  readonly path: string;
  /** Extra words that should find the entry. */
  readonly keywords?: string;
}
