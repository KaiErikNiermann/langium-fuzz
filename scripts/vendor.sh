#!/usr/bin/env bash
# Pack langium-fuzz into a target project's vendor/ directory and print the dependency line.
#
# Until the package is on npm, projects depend on the packed tarball:
#   "langium-fuzz": "file:vendor/langium-fuzz-X.Y.Z.tgz"
# Re-running replaces older tarballs of the package in that directory.
set -euo pipefail

target=${1:?usage: vendor.sh PROJECT_DIR}
here=$(cd "$(dirname "$0")/.." && pwd)
dest="$(cd "$target" && pwd)/vendor"
mkdir -p "$dest"
rm -f "$dest"/langium-fuzz-*.tgz
(cd "$here" && pnpm pack --pack-destination "$dest" >/dev/null)
tarball=$(cd "$dest" && ls langium-fuzz-*.tgz)
echo "packed $dest/$tarball"
echo "add to $target/package.json devDependencies:"
echo "  \"langium-fuzz\": \"file:vendor/$tarball\""
