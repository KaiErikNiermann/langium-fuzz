import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';

interface Manifest {
  readonly engines: { readonly node: string };
  readonly peerDependencies: Readonly<Record<string, string>>;
}

// Only ever the fixed repository paths below.
// eslint-disable-next-line security/detect-non-literal-fs-filename
const read = (path: string): string => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const manifest = JSON.parse(read('package.json')) as Manifest;
const DOCS = ['README.md', 'docs/src/routes/docs/installation/+page.md'];

// The docs quote the version ranges; this keeps them in step with package.json.
describe.each(DOCS)('%s', (path) => {
  const text = read(path);

  test.each(Object.entries(manifest.peerDependencies))('quotes the %s range', (name, range) => {
    expect(text).toContain(`\`${range}\``);
    expect(text).toContain(name);
  });

  test.each(manifest.engines.node.split(' || '))('quotes the Node range %s', (range) => {
    expect(text).toContain(`\`${range}\``);
  });
});
