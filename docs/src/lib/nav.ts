/**
 * Every page of the site, in reading order. The sidebar, the page titles,
 * the previous/next links and the search palette all read this list.
 */

export interface NavPage {
  readonly title: string;
  /** Route without the base path, as `resolve()` takes it. */
  readonly path: string;
  /** One line for the palette and the overview cards. */
  readonly summary: string;
}

export interface NavSection {
  readonly title: string;
  readonly pages: readonly NavPage[];
}

export const NAV: readonly NavSection[] = [
  {
    title: 'Start',
    pages: [
      {
        title: 'Introduction',
        path: '/',
        summary: 'What langium-fuzz is',
      },
      {
        title: 'Installation',
        path: '/docs/installation',
        summary:
          'Vendoring a tarball until it is on npm, and the peer dependencies',
      },
      {
        title: 'Quickstart',
        path: '/docs/quickstart',
        summary: 'A fuzz suite for a Langium language in vitest',
      },
    ],
  },
  {
    title: 'Guide',
    pages: [
      {
        title: 'The generator',
        path: '/docs/guide/generator',
        summary: 'grammarArbitrary and its options',
      },
      {
        title: 'Properties',
        path: '/docs/guide/properties',
        summary:
          'The standard parser, formatter and language server properties',
      },
      {
        title: 'Integrating into a project',
        path: '/docs/guide/integration',
        summary:
          'When it is worth it, setup, replacing an existing fuzzer and triaging the first failures',
      },
      {
        title: 'Limits',
        path: '/docs/guide/limits',
        summary: 'What the generator and the properties cannot do',
      },
    ],
  },
  {
    title: 'Reference',
    pages: [
      {
        title: 'API reference',
        path: '/api',
        summary: 'Every export of langium-fuzz and langium-fuzz/vitest',
      },
    ],
  },
  {
    title: 'Examples',
    pages: [
      {
        title: 'Finding grammar bugs',
        path: '/examples/finding-grammar-bugs',
        summary: 'A worked example on a toy Langium grammar',
      },
    ],
  },
];

export const PAGES: readonly (NavPage & {readonly section: string})[] =
  NAV.flatMap((section) =>
    section.pages.map((page) => ({...page, section: section.title}))
  );

/** The page at `path`, ignoring a trailing slash. */
export function pageAt(path: string) {
  const bare = path.length > 1 ? path.replace(/\/$/, '') : path;
  return PAGES.find((page) => page.path === bare);
}
