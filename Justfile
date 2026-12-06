set shell := ["bash", "-eu", "-o", "pipefail", "-c"]

# Recipe arguments also reach the shell as $1, $2, ...: "$@" passes each one as a single word.
set positional-arguments

# The repository on GitHub, named so gh never has to guess it.
repo := "KaiErikNiermann/langium-fuzz"

# List recipes
default:
    @just --list

# --- Development setup ---

# Install dependencies
install:
    pnpm install

# --- Library ---

# Build dist/ (JavaScript and declarations)
build:
    pnpm run build

# Type-check sources and tests
typecheck:
    pnpm exec tsc -p tsconfig.json

# Lint with ESLint (typescript-eslint strict, sonarjs, unicorn, security)
lint:
    pnpm exec eslint . --max-warnings 0

# Check formatting with Prettier
format-check:
    pnpm exec prettier --check .

# Format with Prettier
format:
    pnpm exec prettier --write .

# Run the test suite
test *args:
    pnpm exec vitest run "$@"

# --- Project rules ---

# Run the project's semgrep rules (.semgrep/) over the code; needs `poetry install --no-root` in .lint once
semgrep:
    cd .lint && EIO_BACKEND=posix poetry run semgrep --metrics=off --error --quiet --config ../.semgrep ../src ../scripts ../examples ../test

# Test the project's semgrep rules against their planted ruleid/ok cases
semgrep-test:
    #!/usr/bin/env bash
    set -euo pipefail
    # `semgrep --test DIR` skips dot-directories, so each rule is tested with its own file named explicitly.
    cd .lint
    for rule in ../.semgrep/*.yml; do
        EIO_BACKEND=posix poetry run semgrep --metrics=off --test --config "$rule" "${rule%.yml}.ts"
    done

# Report copy-pasted code in the library, scripts and examples (.jscpd.json)
duplication:
    pnpm exec jscpd

# --- Dogfooding ---

# Sample the generator on .langium grammars: parse failures, lexer rejections, warnings
dogfood +grammars:
    node scripts/dogfood.ts "$@"

# Stress-test the generator on N generated grammars (seed: LANGIUM_FUZZ_META_SEED, "random" for a fresh one)
fuzz-meta runs="300":
    LANGIUM_FUZZ_META_RUNS="$1" pnpm exec vitest run test/meta.test.ts

# Pack the library into PROJECT/vendor/ for a project to depend on
vendor project: build
    scripts/vendor.sh "{{ project }}"

# --- Docs ---

# Serve the docs site with live reload (builds the library and the API data first)
docs: install
    pnpm --dir docs run dev

# Type-check, lint and build the docs site
check-docs:
    pnpm --dir docs run check
    pnpm --dir docs run lint
    pnpm --dir docs run build

# Build the docs site as GitHub Pages serves it (under /langium-fuzz)
docs-build-pages:
    BASE_PATH=/langium-fuzz pnpm --dir docs run build

# Preview the built docs site
docs-preview:
    pnpm --dir docs run preview

# --- Backlog board ---
#
# Tasks live in backlog/ (gitignored: local planning, not shared). The board is a fork of Backlog.md
# that adds a Graph view; it serves this project on port 6432 so it can run beside other projects'
# boards on the default 6420.

# Checkout of the Backlog.md fork that adds a Graph view to the web board (override: BACKLOG_BOARD_DIR)
board_dir := env("BACKLOG_BOARD_DIR", home_directory() / "Projects/ext-projects/Backlog.md")

# Build the board fork (needs bun 1.4.4); run again after pulling or editing the fork
board-build:
    cd {{ board_dir }} && bun install --frozen-lockfile --ignore-scripts && bun scripts/build.ts

# Open this project's Backlog board (LAN host + printed ?token= URL; `just board 6432 127.0.0.1` stays local)
board port="6432" host=env("BACKLOG_BOARD_HOST", ""):
    #!/usr/bin/env bash
    set -euo pipefail
    # On a non-loopback address the server refuses every request without a session token: open the
    # `?token=` URL it prints once per browser (it sets a cookie), or send `Authorization: Bearer
    # <token>`. The token is random per start; BACKLOG_BROWSER_TOKEN (16+ characters) keeps it across
    # restarts. Anyone who holds it can edit tasks, so treat the URL as a password.
    test -x {{ board_dir }}/dist/backlog || { echo "no build in {{ board_dir }}: run just board-build (or set BACKLOG_BOARD_DIR)" >&2; exit 1; }
    test -f backlog/config.yml || { echo "no backlog/ here: run {{ board_dir }}/dist/backlog init" >&2; exit 1; }
    host={{ quote(host) }}
    if [ -z "$host" ]; then
        # The source address of the default route, i.e. this machine's LAN address.
        host=$(ip -4 route get 1.1.1.1 2>/dev/null | awk '{for (i = 1; i < NF; i++) if ($i == "src") { print $(i + 1); exit }}' || true)
        host=${host:-127.0.0.1}
    fi
    echo "board on http://$host:{{ port }} (open the ?token= URL printed below unless the host is 127.0.0.1)" >&2
    exec {{ board_dir }}/dist/backlog browser --port {{ port }} --host "$host" --no-open

# --- Versioning ---

# Show the current version
version:
    @just _version

# Internal: print the version from package.json, its source of truth
_version:
    @node -p "require('./package.json').version"

# Internal: write the version everywhere it lives (package.json only; docs/ is private)
_sync-versions version:
    npm pkg set version="{{ version }}"

# Internal: strip an optional leading 'v' and validate X.Y.Z[-pre] (prints it)
_normalize-version version:
    #!/usr/bin/env bash
    set -euo pipefail
    v="{{ version }}"
    v="${v#v}"
    if [[ ! "$v" =~ ^[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]+)?$ ]]; then
      echo "error: invalid version '{{ version }}', expected X.Y.Z (a leading v is allowed)" >&2
      exit 1
    fi
    printf '%s' "$v"

# Internal: the next version for a bump kind (major | minor | patch)
_bumped kind:
    #!/usr/bin/env bash
    set -euo pipefail
    IFS='.' read -r major minor patch <<< "$(just _version | cut -d- -f1)"
    case "{{ kind }}" in
      major) echo "$((major + 1)).0.0" ;;
      minor) echo "$major.$((minor + 1)).0" ;;
      patch) echo "$major.$minor.$((patch + 1))" ;;
      *) echo "error: bump kind must be major, minor or patch, not '{{ kind }}'" >&2; exit 1 ;;
    esac

# --- Release ---
#
# just release minor -> just gh-release NOTES.md -> just watch-release. Publishing the GitHub
# release runs .github/workflows/release.yml, which attaches the packed tarball to it.

# Bump (major | minor | patch), check, commit, tag, push; then `just gh-release NOTES.md`
release kind="patch":
    #!/usr/bin/env bash
    set -euo pipefail
    just _clean-tree
    just _release "$(just _bumped {{ kind }})"

# Release an exact version (same steps as `release`)
release-version version:
    #!/usr/bin/env bash
    set -euo pipefail
    just _clean-tree
    just _release "$(just _normalize-version {{ version }})"

# Internal: sync, check, commit, tag and push. On a failed check the bump stays in
# place: fix it and re-run `just _release X.Y.Z`, or `git checkout -- .` to drop it.
_release version:
    #!/usr/bin/env bash
    set -euo pipefail
    version="{{ version }}"
    just _sync-versions "$version"
    just check
    git add -u
    git commit -m "chore(release): $version"
    git tag "v$version"
    git push
    git push origin "v$version"
    echo "Tagged and pushed v$version. Next: just gh-release NOTES.md, then just watch-release"

# Tag the current version as it is, without a bump (the first release, or a missed tag)
tag-current:
    #!/usr/bin/env bash
    set -euo pipefail
    just _clean-tree
    tag="v$(just _version)"
    git tag "$tag"
    git push origin "$tag"
    echo "Tagged and pushed $tag. Next: just gh-release NOTES.md"

# Internal: refuse to release from a tree with uncommitted changes
_clean-tree:
    #!/usr/bin/env bash
    set -euo pipefail
    if [ -n "$(git status --porcelain --untracked-files=no)" ]; then
      echo "error: commit or stash your changes first; a release commit holds only the version." >&2
      exit 1
    fi

# Create the GitHub release for the current version; notes from a file, else a draft
gh-release notes="":
    #!/usr/bin/env bash
    set -euo pipefail
    tag="v$(just _version)"
    if [ -n "{{ notes }}" ]; then
      gh release create "$tag" -R {{ repo }} --title "$tag" --notes-file "{{ notes }}"
    else
      gh release create "$tag" -R {{ repo }} --title "$tag" --notes "" --draft
      echo "Created $tag as a draft: write its notes on GitHub, then publish it."
    fi

# Watch a release's workflow run, then check the packed tarball is attached to it
watch-release tag="":
    #!/usr/bin/env bash
    set -euo pipefail
    tag="{{ tag }}"
    tag="${tag:-v$(just _version)}"
    # The run is found by its tag, never as "the latest run": other pushes share the list.
    run=""
    for _ in $(seq 1 30); do
      run=$(gh run list -R {{ repo }} --workflow release.yml --branch "$tag" -L 1 --json databaseId --jq '.[0].databaseId // empty')
      [ -n "$run" ] && break
      sleep 10
    done
    if [ -z "$run" ]; then echo "error: no release run for $tag after 5 minutes" >&2; exit 1; fi
    gh run watch "$run" -R {{ repo }} --exit-status --interval 30
    asset="langium-fuzz-${tag#v}.tgz"
    # Captured first: under pipefail, `gh ... | grep -q` fails when grep exits before gh is done writing.
    assets=$(gh release view "$tag" -R {{ repo }} --json assets --jq '.assets[].name')
    if grep -Fxq -- "$asset" <<<"$assets"; then
      echo "$tag has $asset attached"
    else
      echo "error: the release run passed but $tag has no $asset" >&2
      exit 1
    fi

# Re-run the release workflow for an existing release (re-attaches the tarball)
release-rerun tag="":
    #!/usr/bin/env bash
    set -euo pipefail
    tag="{{ tag }}"
    tag="${tag:-v$(just _version)}"
    gh workflow run release.yml -R {{ repo }} -f tag="$tag"
    echo "Started the release workflow for $tag: just watch-release $tag"

# --- Combined ---

# Everything the pre-push hook runs
check: format-check lint typecheck semgrep semgrep-test duplication test build check-docs
