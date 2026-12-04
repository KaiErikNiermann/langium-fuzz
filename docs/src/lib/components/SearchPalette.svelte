<!--
  The site search: a dialog with one input over every page, heading and API
  symbol, matched with Fuse.js. The index is fetched from /search.json the
  first time the palette opens.
-->
<script lang="ts">
  import {goto} from '$app/navigation';
  import Fuse from 'fuse.js';

  import Icon from './Icon.svelte';
  import type {SearchEntry} from '#lib/search/entries.ts';
  import {routeHref} from '#lib/route-href.ts';

  const MAX_RESULTS = 30;

  let dialog: HTMLDialogElement | undefined = $state();
  let input: HTMLInputElement | undefined = $state();
  let query = $state('');
  let active = $state(0);
  let fuse: Fuse<SearchEntry> | undefined = $state();
  let failure = $state('');
  let loading: Promise<void> | undefined;

  const results = $derived.by(() => {
    if (!fuse) return [];
    const text = query.trim();
    // With nothing typed, list the pages.
    return text === ''
      ? fuse
          .getIndex()
          .docs.filter((entry) => entry.kind === 'page')
          .slice(0, MAX_RESULTS)
      : fuse.search(text, {limit: MAX_RESULTS}).map((result) => result.item);
  });
  const activeId = $derived(
    results.length > active ? `search-${active}` : undefined
  );

  async function load(): Promise<void> {
    try {
      const response = await fetch(routeHref('/search.json'));
      if (!response.ok)
        throw new Error(`search index: HTTP ${response.status}`);
      const entries = (await response.json()) as SearchEntry[];
      fuse = new Fuse(entries, {
        keys: [
          {name: 'title', weight: 3},
          {name: 'keywords', weight: 1},
          {name: 'context', weight: 1},
        ],
        threshold: 0.3,
        ignoreLocation: true,
      });
    } catch (error) {
      failure = error instanceof Error ? error.message : String(error);
      loading = undefined;
    }
  }

  /** Open the palette, optionally with text already typed. */
  export function open(search = ''): void {
    query = search;
    active = 0;
    failure = '';
    loading ??= load();
    dialog?.showModal();
    input?.focus();
  }

  function go(entry: SearchEntry | undefined): void {
    if (!entry) return;
    dialog?.close();
    void goto(routeHref(entry.path));
  }

  function onkeydown(event: KeyboardEvent): void {
    const last = results.length - 1;
    switch (event.key) {
      case 'ArrowDown': {
        active = Math.min(active + 1, last);
        break;
      }
      case 'ArrowUp': {
        active = Math.max(active - 1, 0);
        break;
      }
      case 'Enter': {
        go(results[active]);
        break;
      }
      default: {
        return;
      }
    }
    event.preventDefault();
    document
      .querySelector('[data-search-item][aria-selected="true"]')
      ?.scrollIntoView({block: 'nearest'});
  }

  function onwindowkeydown(event: KeyboardEvent): void {
    if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'k') {
      return;
    }
    event.preventDefault();
    if (dialog?.open) dialog.close();
    else open();
  }

  // A click on the backdrop lands on the dialog itself, not on its content.
  function closeOnBackdrop(event: MouseEvent): void {
    if (event.target === event.currentTarget) dialog?.close();
  }
</script>

<svelte:window onkeydown={onwindowkeydown} />

<!-- The backdrop click is a mouse convenience; Escape closes the dialog natively. -->
<!-- svelte-ignore a11y_click_events_have_key_events -->
<dialog
  bind:this={dialog}
  class="palette"
  aria-label="Search the docs"
  onclick={closeOnBackdrop}
>
  <div class="flex items-center gap-2 border-b border-edge px-3">
    <Icon name="search" size={16} />
    <input
      bind:this={input}
      bind:value={query}
      type="search"
      role="combobox"
      aria-expanded="true"
      aria-controls="search-results"
      aria-activedescendant={activeId}
      class="h-11 min-w-0 flex-1 bg-transparent font-ui text-base text-ink outline-none placeholder:text-ink-dim"
      placeholder="Search the docs"
      autocomplete="off"
      spellcheck="false"
      oninput={() => (active = 0)}
      {onkeydown}
    />
  </div>
  <ul
    id="search-results"
    role="listbox"
    class="flex max-h-(--palette-results) flex-col overflow-y-auto overscroll-contain p-2"
  >
    {#if failure}
      <li class="px-2 py-2 text-sm text-danger" role="alert">{failure}</li>
    {:else if !fuse}
      <li class="px-2 py-2 text-sm text-ink-dim">Loading the index</li>
    {:else if results.length === 0}
      <li class="px-2 py-2 text-sm text-ink-dim">No results</li>
    {/if}
    {#each results as entry, index (entry.id)}
      <!-- The input owns the keyboard; options follow aria-activedescendant. -->
      <!-- svelte-ignore a11y_click_events_have_key_events -->
      <li
        id="search-{index}"
        role="option"
        aria-selected={index === active}
        data-search-item
        class="palette-item"
        onclick={() => go(entry)}
        onpointermove={() => (active = index)}
      >
        <span class="truncate font-ui text-sm">{entry.title}</span>
        <span class="truncate font-ui text-xs text-ink-dim">
          {entry.context}
        </span>
      </li>
    {/each}
  </ul>
  <footer class="palette-footer">
    <span><kbd>Up</kbd> <kbd>Down</kbd> move</span>
    <span><kbd>Enter</kbd> go</span>
    <span><kbd>Esc</kbd> close</span>
  </footer>
</dialog>

<style>
  .palette:not([open]) {
    display: none;
  }

  .palette {
    inline-size: var(--palette-width);
    margin-inline: auto;
    margin-block: var(--palette-top) auto;
    padding: 0;
    overflow: hidden;
    border: var(--hairline);
    border-radius: var(--radius-md);
    background: var(--color-surface);
    color: var(--color-ink);
    box-shadow: var(--shadow-pop);
  }

  .palette::backdrop {
    background: color-mix(in oklch, var(--color-surface) 60%, transparent);
    backdrop-filter: var(--palette-blur);
  }

  /* The palette is not an ancestor of anything it lays out beyond the list,
     so the rows are plain flex items: title first, context beside it. */
  .palette-item {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: var(--space-4);
    padding-block: var(--space-1-5);
    padding-inline: var(--space-2);
    border-radius: var(--radius-sm);
    cursor: pointer;
  }

  .palette-item[aria-selected='true'] {
    background: var(--color-accent-soft);
  }

  .palette-footer {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-4);
    padding-block: var(--space-2);
    padding-inline: var(--space-4);
    border-block-start: var(--hairline);
    background: var(--color-raised);
    color: var(--color-ink-dim);
    font-family: var(--font-ui);
    font-size: var(--text-xs);
  }

  .palette-footer kbd {
    padding-inline: var(--space-1);
    border: var(--hairline);
    border-radius: var(--radius-sm);
    font-family: var(--font-mono);
  }
</style>
