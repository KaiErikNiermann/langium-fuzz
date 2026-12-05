import {readFile, realpath} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

import adapter from '@sveltejs/adapter-static';
import {sveltekit} from '@sveltejs/kit/vite';
import {vitePreprocess} from '@sveltejs/vite-plugin-svelte';
import tailwindcss from '@tailwindcss/vite';
import {mdsvex, type MdsvexOptions} from 'mdsvex';
import {defineConfig, type Plugin} from 'vite';

import {highlight} from './highlight.ts';

const root = path.dirname(fileURLToPath(import.meta.url));

// SvelteKit wants `paths.base` empty or root-relative. BASE_PATH comes from
// the Pages workflow; a malformed value fails here instead of shipping a site
// whose links all break.
function basePath(): '' | `/${string}` {
  if (process.argv.includes('dev')) return '';
  const base = process.env['BASE_PATH'] ?? '';
  if (base === '' || base.startsWith('/')) return base as '' | `/${string}`;
  throw new Error(
    `BASE_PATH must be empty or start with "/", got ${JSON.stringify(base)}`
  );
}

const BASE = basePath();

const mdsvexOptions: MdsvexOptions = {
  extensions: ['.md'],
  // Fenced blocks only; inline code stays plain. mdsvex escapes the HTML for Svelte.
  highlight: (code, {lang, meta, inline}) =>
    inline ? null : highlight(code, lang, {meta}),
  // Markdown links are written from the site root (`/docs/guide/limits`): put
  // the base path in front, so they work when the site is served from a
  // subfolder. The prerender crawl fails the build on any that break.
  ...(BASE !== '' && {links: {base: BASE}}),
  heading_ids: true,
  // The pages were written for mdsvex 0.x, which had smart punctuation on.
  smart_punctuation: true,
  // Element replacements (a table that scrolls on its own, see Table.svelte).
  components: new URL('src/lib/markdown/index.ts', import.meta.url),
};

const QUERY = '?highlight';
const VIRTUAL = '\0highlight:';
// Ends the id in .js: an id ending in .css is CSS to Vite, virtual or not.
const SUFFIX = '.highlight.js';

/**
 * `import html from '../../examples/file.ts?highlight'` gives the file as
 * highlighted HTML, so an example page shows the very file the repository
 * runs. Files outside this directory (the repository's `examples/`) are
 * highlighted without twoslash: their own project type-checks them. The import is
 * resolved to a virtual id, so no other plugin (Vite's CSS pipeline, for a
 * stylesheet) takes the file for its own.
 */
function highlightImports(): Plugin {
  return {
    name: 'langium-fuzz-docs:highlight',
    enforce: 'pre',
    async resolveId(source, importer) {
      if (!source.endsWith(QUERY)) return;
      const file = await this.resolve(source.slice(0, -QUERY.length), importer);
      return file ? `${VIRTUAL}${file.id}${SUFFIX}` : undefined;
    },
    async load(id) {
      if (!id.startsWith(VIRTUAL)) return;
      const file = id.slice(VIRTUAL.length, -SUFFIX.length);
      this.addWatchFile(file);
      const own = file.startsWith(path.join(root, 'src') + path.sep);
      const html = highlight(
        await readFile(file, 'utf8'),
        path.extname(file).slice(1),
        own ? {} : {meta: 'notwoslash'}
      );
      return `export default ${JSON.stringify(html)};`;
    },
  };
}

// The library (a workspace link) resolves outside this directory, and the
// example pages import sources from ../examples; the dev server only serves
// files under the roots it is told about.
const linked = await Promise.all(
  ['node_modules/langium-fuzz'].map((dir) => realpath(path.join(root, dir)))
);
const repository = path.resolve(root, '..');

export default defineConfig({
  plugins: [
    highlightImports(),
    mdsvex(mdsvexOptions),
    tailwindcss(),
    sveltekit({
      extensions: ['.svelte', '.md'],
      preprocess: [vitePreprocess()],
      // Runes for the site's own components; packages compile as they ship.
      dynamicCompileOptions: ({filename}) =>
        filename.startsWith(path.join(root, 'src') + path.sep)
          ? {runes: true}
          : undefined,
      adapter: adapter({
        pages: 'build',
        assets: 'build',
        fallback: '404.html',
        strict: true,
      }),
      paths: {base: BASE},
      prerender: {handleHttpError: 'fail', handleMissingId: 'fail'},
    }),
  ],
  server: {
    port: 5175,
    fs: {allow: [root, repository, ...linked]},
  },
});
