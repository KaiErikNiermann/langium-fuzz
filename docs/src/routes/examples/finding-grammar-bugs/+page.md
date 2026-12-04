<script lang="ts">
  import ExampleSource from '#lib/components/ExampleSource.svelte';

  // Source files from the repository's examples/ directory are imported with
  // `?highlight`, which gives the file as highlighted HTML at build time.
  // From this page, the repository root is five directories up:
  //
  // import grammar from '../../../../../examples/toy.langium?highlight';
  // import suite from '../../../../../examples/toy.fuzz.test.ts?highlight';
</script>

# Finding grammar bugs

TODO: what this page covers, in one line.

## The toy grammar

TODO: the grammar and what it is meant to accept.

<!-- <ExampleSource html={grammar} file="examples/toy.langium" /> -->

## The fuzz suite

TODO: the suite that fuzzes it.

<!-- <ExampleSource html={suite} file="examples/toy.fuzz.test.ts" /> -->

## What it finds

TODO: the failures, their shrunk counterexamples and the fixes.
