<!--
  A source file from the repository, shown as highlighted code with its path
  above it. `html` is what `import html from '<path>?highlight'` gives.
-->
<script lang="ts">
  interface Props {
    /** The file as highlighted HTML (an `?highlight` import). */
    html: string;
    /** The file's path in the repository, shown as the caption. */
    file: string;
  }

  let {html, file}: Props = $props();
</script>

<figure class="flex flex-col gap-1">
  <figcaption class="font-mono text-xs text-ink-dim">{file}</figcaption>
  <!-- eslint-disable-next-line svelte/no-at-html-tags -- highlighted at build time from a file in this repository -->
  {@html html}
</figure>
