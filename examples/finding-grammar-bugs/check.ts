import * as fc from 'fast-check';

/** Runs `property` and returns what happened instead of throwing, as `fc.check` did before fast-check 5. */
export async function check<Ts>(property: fc.Property<Ts>, parameters: fc.Parameters<Ts>): Promise<fc.RunDetails<Ts>> {
  const runs: fc.RunDetails<Ts>[] = [];
  const collect: fc.Plugin<Ts> = () => ({
    onAllRunsComplete: (details) => {
      runs.push(details);
    },
  });
  // Without the default plugins nothing reports a failure by rejecting.
  await fc.assert(property, { ...parameters, noDefaultPlugins: true, plugins: [collect] });
  const [details] = runs;
  if (details === undefined) throw new Error('fast-check reported no run details');
  return details;
}
