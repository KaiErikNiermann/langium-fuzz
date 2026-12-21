/**
 * Checks, when langium-fuzz is imported, that the langium and fast-check it resolves are versions it works with.
 *
 * Package managers only warn about an unmet peer dependency at install time (pnpm installs anyway), and a version
 * langium-fuzz cannot use then fails deep inside the generator with an error that names neither package. A version
 * known to break throws here instead; one that is only outside the tested range gets a process warning.
 */
import * as fc from 'fast-check';
import { readFileSync } from 'node:fs';
import { findPackageJSON } from 'node:module';
import semver from 'semver';

export type PeerName = 'langium' | 'fast-check';

export interface Peer {
  readonly name: PeerName;
  /** The installed version. */
  readonly found: string;
  /** The range in langium-fuzz's `peerDependencies`: the versions it is tested with. */
  readonly supported: string;
}

export type Verdict = { readonly kind: 'ok' } | { readonly kind: 'untested' | 'broken'; readonly message: string };

interface Breakage {
  readonly name: PeerName;
  readonly range: string;
  readonly reason: string;
}

/** Versions seen to fail, with what fails. Anything else outside the peer range is only untested. */
export const BROKEN: readonly Breakage[] = [
  {
    name: 'langium',
    range: '<4.0.0-0',
    reason: 'the generator needs the Langium 4 grammar API (langium 3.5.0 has no `GrammarAST.isInfixRule`)',
  },
  {
    name: 'fast-check',
    range: '<5.0.0-0',
    reason: 'the properties give async predicates to `fc.property`, which fast-check 4.11.0 reports as failing even on correct input',
  },
];

const OPTIONS = { includePrerelease: true };

/** Whether `peer.found` is in the supported range, outside it but untested, or a version known to break. */
export function judgePeer(peer: Peer): Verdict {
  const { name, found, supported } = peer;
  const broken = BROKEN.find((entry) => entry.name === name && semver.satisfies(found, entry.range, OPTIONS));
  if (broken !== undefined) {
    return {
      kind: 'broken',
      message: `langium-fuzz does not work with ${name} ${found} (it supports ${name}@${supported}): ${broken.reason}. Install ${name}@${supported}.`,
    };
  }
  if (semver.satisfies(found, supported, OPTIONS)) return { kind: 'ok' };
  return {
    kind: 'untested',
    message: `langium-fuzz is tested with ${name}@${supported}, but ${name} ${found} is installed. It may work; if a property fails in a way that looks like a bug in langium-fuzz, install ${name}@${supported} first to rule out the version.`,
  };
}

interface PackageJson {
  readonly version: string;
  readonly peerDependencies: Readonly<Record<PeerName, string>>;
}

function readPackageJson(path: string): Partial<PackageJson> {
  // The path comes from Node's own package resolution, not from input.
  // eslint-disable-next-line security/detect-non-literal-fs-filename
  return JSON.parse(readFileSync(path, 'utf8')) as Partial<PackageJson>;
}

/** The installed peers next to their supported ranges, or `undefined` where a package.json cannot be found (a bundle). */
export function installedPeers(): readonly Peer[] | undefined {
  const own = findPackageJSON(import.meta.url);
  const langium = findPackageJSON('langium', import.meta.url);
  if (own === undefined || langium === undefined) return undefined;
  const supported = readPackageJson(own).peerDependencies;
  const langiumVersion = readPackageJson(langium).version;
  if (supported === undefined || langiumVersion === undefined) return undefined;
  return [
    { name: 'langium', found: langiumVersion, supported: supported.langium },
    { name: 'fast-check', found: fc.__version, supported: supported['fast-check'] },
  ];
}

/** Throws for a peer version known to break and emits a `LANGIUM_FUZZ_PEER` warning for an untested one. */
export function checkPeers(peers: readonly Peer[] | undefined = installedPeers()): void {
  const verdicts = (peers ?? []).map((peer) => judgePeer(peer));
  const messages = (kind: 'broken' | 'untested'): string[] =>
    verdicts.filter((verdict): verdict is Extract<Verdict, { message: string }> => verdict.kind === kind).map((verdict) => verdict.message);
  const broken = messages('broken');
  if (broken.length > 0) throw new Error(broken.join('\n'));
  for (const message of messages('untested')) process.emitWarning(message, { code: 'LANGIUM_FUZZ_PEER' });
}
