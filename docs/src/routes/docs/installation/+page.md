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

| Package | Range | Needed for |
| --- | --- | --- |
| `langium` | `^4.4.2` | everything |
| `fast-check` | `^4.11.0` | everything |
| `vitest` | `^5.1.2` | only `langium-fuzz/vitest`, the `fuzzSuite` helper |

pnpm installs a package even when a peer is out of range, with only a warning at install time, so langium-fuzz checks the Langium and fast-check it loads when it is imported. A version known not to work (Langium before 4, fast-check 5) throws an error that names the version and what fails. A version that is only outside the tested range, such as Langium 4.0 or fast-check 3, emits a Node warning with the code `LANGIUM_FUZZ_PEER`; it may work, but install a version in range before you report a failure that looks like a bug in langium-fuzz. `node --disable-warning=LANGIUM_FUZZ_PEER` hides the warning.

Node needs to be in Langium's own range: `^22.22.2`, `^24.15.0` or `>=26`. The package is ESM only, as Langium is.
