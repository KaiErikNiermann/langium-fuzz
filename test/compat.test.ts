import semver from 'semver';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { BROKEN, checkPeers, installedPeers, judgePeer, type Peer } from '../src/compat.ts';

const LANGIUM = '^4.4.2';
const FAST_CHECK = '^4.11.0';

const peer = (found: string): Peer => ({ name: 'langium', found, supported: LANGIUM });

describe('judgePeer', () => {
  test.each([
    ['langium', '4.4.2', LANGIUM],
    ['langium', '4.9.0', LANGIUM],
    ['fast-check', '4.11.0', FAST_CHECK],
  ] as const)('%s %s is in range: no message', (name, found, supported) => {
    expect(judgePeer({ name, found, supported })).toEqual({ kind: 'ok' });
  });

  // Each version below was installed next to langium-fuzz and run: 4.0.3 and 3.23.2 ran, 3.5.0 and 5.0.0-beta threw.
  test.each([
    ['langium', '4.0.3', LANGIUM, 'untested'],
    ['fast-check', '3.23.2', FAST_CHECK, 'untested'],
    ['langium', '3.5.0', LANGIUM, 'broken'],
    ['fast-check', '5.0.0-beta', FAST_CHECK, 'broken'],
  ] as const)('%s %s is %s', (name, found, supported, kind) => {
    const verdict = judgePeer({ name, found, supported });
    expect(verdict.kind).toBe(kind);
    expect(verdict).toHaveProperty('message', expect.stringContaining(`${name} ${found}`));
    expect(verdict).toHaveProperty('message', expect.stringContaining(`${name}@${supported}`));
  });

  test('no supported version is called broken', () => {
    for (const entry of BROKEN) {
      const supported = entry.name === 'langium' ? LANGIUM : FAST_CHECK;
      expect(semver.intersects(entry.range, supported, { includePrerelease: true }), `${entry.name} ${entry.range}`).toBe(false);
    }
  });
});

describe('checkPeers', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  test('throws for a version known to break', () => {
    expect(() => {
      checkPeers([peer('3.5.0')]);
    }).toThrow(/langium 3\.5\.0.*GrammarAST\.isInfixRule/);
  });

  test('warns for an untested version, with a code to filter on', () => {
    const warn = vi.spyOn(process, 'emitWarning').mockReturnValue();
    checkPeers([peer('4.0.3')]);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('langium 4.0.3'), { code: 'LANGIUM_FUZZ_PEER' });
  });

  test('is silent on the versions this repository installs', () => {
    const peers = installedPeers();
    expect(peers?.map((entry) => entry.name)).toEqual(['langium', 'fast-check']);
    const warn = vi.spyOn(process, 'emitWarning').mockReturnValue();
    checkPeers(peers);
    expect(warn).not.toHaveBeenCalled();
  });

  test('reads the supported ranges from package.json', () => {
    expect(installedPeers()?.map((entry) => entry.supported)).toEqual([LANGIUM, FAST_CHECK]);
  });
});
