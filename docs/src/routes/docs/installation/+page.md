# Installation

langium-fuzz is an ES module for Node, used from the test suite of a Langium language. It is not on npm yet, so for now a project depends on a tarball built from a checkout.

## Vendoring a tarball

From a checkout of langium-fuzz, pack it into your project's `vendor/` directory:

```sh
just vendor ../my-language
```

This builds the package, writes `../my-language/vendor/langium-fuzz-X.Y.Z.tgz` (replacing an older tarball of the package there) and prints the dependency line to add to the project's `package.json`:

```json
{
  "devDependencies": {
    "langium-fuzz": "file:vendor/langium-fuzz-0.1.0.tgz"
  }
}
```

Commit the tarball, so that CI and other checkouts install the same build. Run `just vendor` again when the project needs a newer langium-fuzz. Without `just`, `pnpm pack --pack-destination ../my-language/vendor` in the checkout does the same.

## Peer dependencies

langium-fuzz uses your project's own Langium and fast-check, so the generator reads the same grammar and lexer the language runs with:

| Package | Range | That is | Needed for |
| --- | --- | --- | --- |
| `langium` | `^4.5.0` | 4.5.0 up to, not including, 5.0.0 | everything |
| `fast-check` | `^5.0.1` | 5.0.1 up to, not including, 6.0.0 | everything |
| `vitest` | `^5.1.2` | 5.1.2 up to, not including, 6.0.0 | only `langium-fuzz/vitest`, the `fuzzSuite` helper; an optional peer |

pnpm installs a package even when a peer is out of range, with only a warning at install time, so langium-fuzz checks the Langium and fast-check it loads when it is imported (it does not check vitest). Prereleases count as versions, so `4.5.0-beta` is in the Langium range. What happens depends on where the installed version falls:

| Installed | Result |
| --- | --- |
| in the range above | nothing printed |
| `langium` below 4.0.0 | an error on import: the generator needs the Langium 4 grammar API |
| `fast-check` below 5.0.0 | an error on import: the properties rely on `fc.property` awaiting an async predicate |
| any other version, such as `langium` 4.0.0 to 4.4.x or `fast-check` 5.0.0 | a Node warning with the code `LANGIUM_FUZZ_PEER` |

A version that only gets the warning is untested, not known to fail; install a version in range before you report a failure that looks like a bug in langium-fuzz. `node --disable-warning=LANGIUM_FUZZ_PEER` hides the warning.

Node needs to be in Langium's own range: `^22.22.2`, `^24.15.0` or `>=26`. The package is ESM only, as Langium is, so a TypeScript project needs `moduleResolution` set to `node16`, `nodenext` or `bundler`; with `node10` (the old `node`), neither `langium-fuzz` nor `langium-fuzz/vitest` resolves.
