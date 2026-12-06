import { AsyncLocalStorage } from 'node:async_hooks';
import { format } from 'node:util';

/** What `console.error` printed during one run, each call formatted as Node would print it. */
export type ErrorLog = string[];

const active = new AsyncLocalStorage<ErrorLog>();
/** The `console.error` that was in place before the wrapper, while any run is in progress. */
const wrapper: { original: typeof console.error | undefined; users: number } = { original: undefined, users: 0 };

function install(): void {
  wrapper.users += 1;
  if (wrapper.original !== undefined) return;
  const original = console.error;
  wrapper.original = original;
  console.error = (...data: unknown[]): void => {
    const log = active.getStore();
    if (log === undefined) original.apply(console, data);
    else log.push(format(...data));
  };
}

function uninstall(): void {
  wrapper.users -= 1;
  if (wrapper.users > 0 || wrapper.original === undefined) return;
  console.error = wrapper.original;
  wrapper.original = undefined;
}

/**
 * Runs `run` while keeping what it writes to `console.error` instead of printing it, and returns that with
 * the result.
 *
 * Langium logs an exception it catches during a build or completion with `console.error`, and some of those it
 * reports nowhere else. Only calls made from within `run`'s asynchronous context are kept: one wrapper is
 * installed while any run is in progress, and `AsyncLocalStorage` tells whose call it is, so concurrent runs
 * and code outside them print as before.
 */
export async function withErrorLog<T>(run: () => Promise<T>): Promise<{ value: T; log: ErrorLog }> {
  const log: ErrorLog = [];
  install();
  try {
    return { value: await active.run(log, run), log };
  } finally {
    uninstall();
  }
}
