// TypeDoc reads the library's TypeScript API (functions, interfaces, types)
// into JSON for the API reference page.

/** @type {Partial<import('typedoc').TypeDocOptions>} */
export default {
  entryPoints: ['../src/index.ts', '../src/vitest.ts'],
  tsconfig: '../tsconfig.json',
  outputs: [{name: 'json', path: 'src/lib/api/typedoc.json'}],
  readme: 'none',
  excludePrivate: true,
  excludeProtected: true,
  excludeInternal: true,
  excludeExternals: true,
  // Without a git remote TypeDoc cannot build source links and warns; turn
  // this off once the repository has one.
  disableSources: true,
  // Heights' constructor names an internal type the library does not export.
  validation: {notExported: false},
  treatWarningsAsErrors: true,
};
