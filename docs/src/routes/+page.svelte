<script lang="ts">
  import {resolve} from '$app/paths';

  import Icon from '#lib/components/Icon.svelte';
  import {NAV} from '#lib/nav.ts';
  import {routeHref} from '#lib/route-href.ts';
  import {sitePalette} from '#lib/search/control.ts';

  // Every page but this one, grouped as the sidebar groups them.
  const SECTIONS = NAV.map((section) => ({
    ...section,
    pages: section.pages.filter((page) => page.path !== '/'),
  })).filter((section) => section.pages.length > 0);
</script>

<section class="flex flex-col gap-6 pt-6">
  <h1 class="font-ui text-2xl font-semibold tracking-tight">langium-fuzz</h1>
  <p class="max-w-(--measure) text-lg text-ink-dim">
    Grammar-based fuzzing for Langium languages. langium-fuzz derives fast-check
    generators from the grammar your language already has, checks every
    generated document against its real lexer, and runs a standard set of
    parser, formatter and language server properties over generated, mutated and
    real documents. Failures shrink to a document of a few tokens.
  </p>
  <div class="flex flex-wrap gap-3">
    <a
      href={resolve('/docs/quickstart')}
      class="flex h-9 items-center gap-2 rounded-md bg-accent px-4 font-ui text-sm font-medium text-on-accent no-underline hover:opacity-90"
    >
      Get started <Icon name="arrow-right" size={14} />
    </a>
    <button
      type="button"
      class="flex h-9 items-center gap-2 rounded-md border border-edge px-4 font-ui text-sm font-medium hover:border-accent"
      onclick={() => sitePalette.open()}
    >
      <Icon name="search" size={14} /> Search these docs
    </button>
  </div>
</section>

{#each SECTIONS as section (section.title)}
  <section class="flex flex-col gap-3">
    <h2 class="font-ui text-xl font-semibold">{section.title}</h2>
    <ul class="cards">
      {#each section.pages as page (page.path)}
        <li>
          <a
            href={routeHref(page.path)}
            class="flex h-full flex-col gap-1 rounded-md border border-edge p-4 text-ink no-underline hover:border-accent"
          >
            <span class="font-ui text-sm font-semibold">{page.title}</span>
            <span class="text-sm text-ink-dim">{page.summary}</span>
          </a>
        </li>
      {/each}
    </ul>
  </section>
{/each}
