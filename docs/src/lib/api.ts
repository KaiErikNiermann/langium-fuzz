/**
 * The API reference as pages receive it (built by `#lib/server/api.ts`).
 * HTML fields are rendered at build time from the library's own comments.
 */

export interface ApiMember {
  readonly name: string;
  /** Fragment id on the API page. */
  readonly anchor: string;
  /** Highlighted TypeScript, empty when the member has no type of its own. */
  readonly signature: string;
  readonly description: string;
}

export type ApiEntryKind =
  'function' | 'const' | 'class' | 'interface' | 'type';

export interface ApiEntry {
  readonly kind: ApiEntryKind;
  readonly name: string;
  readonly anchor: string;
  readonly signature: string;
  readonly description: string;
  /** Link to the declaration in the repository; empty until the repository has a remote. */
  readonly source: string;
  /** An interface's or class's properties; empty otherwise. */
  readonly members: readonly ApiMember[];
}

export interface ApiModule {
  /** What to import it from: `@appulsauce/ninja-keys` or its `/catsearch`. */
  readonly specifier: string;
  readonly entries: readonly ApiEntry[];
}

export interface ApiReference {
  readonly modules: readonly ApiModule[];
}
